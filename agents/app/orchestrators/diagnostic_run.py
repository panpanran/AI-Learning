from __future__ import annotations

import uuid
from typing import Any

from app.agents.generator import generate_mcq_batch
from app.agents.form_planner import extend_forms_for_extra_slots, plan_question_forms
from app.agents.lint_collector import active_lints_for_prompt
from app.agents.planner import (
    build_knowledge_point_ids_plan,
    ensure_figure_coverage_in_plan,
    plan_rationale,
    should_force_figure_coverage,
)
from app.workers.question_figure import stamp_figures_on_questions
from app.workers.stem_policy import drop_mental_strategy_questions
from app.agents.question_type_plan import (
    build_question_type_plan,
    classify_question_shape,
    fill_remaining_any_type,
    fill_type_slots,
    stamp_type,
)
from app.models import DiagnosticRunRequest, DiagnosticRunResponse, QualityRunRequest
from app.orchestrators.diagnostic import run_diagnostic_quality
from app.workers.dedupe import (
    compute_metadata_structural_key,
    dedupe_questions,
    ensure_content_hash,
)
from app.workers.persist import (
    fetch_global_avoid_metadata,
    fetch_hashes_in_db,
    fetch_kp_usage_counts,
    fetch_structural_keys_in_db,
    persist_question,
)


def build_coverage_and_gen_plan(
    kp_list: list[dict[str, Any]],
    num: int,
    ask_n: int,
    *,
    kp_usage_counts: dict[int, int] | None = None,
    force_figure_coverage: bool = False,
) -> tuple[list[int], list[int]]:
    """Return (coverage_plan of len num, gen_plan = coverage + extras).

    Over-gen slots extend the same coverage plan; they are not a second
    independent shuffle of length ask_n (FS-20261024 AC-1).
    """
    coverage = build_knowledge_point_ids_plan(kp_list, num, kp_usage_counts=kp_usage_counts)
    coverage = ensure_figure_coverage_in_plan(
        coverage, kp_list, enabled=force_figure_coverage
    )
    extra_n = max(0, ask_n - num)
    if extra_n <= 0:
        return coverage, list(coverage)
    extras = build_knowledge_point_ids_plan(kp_list, extra_n, kp_usage_counts=kp_usage_counts)
    return coverage, list(coverage) + list(extras)


def align_questions_to_plan(questions: list[dict[str, Any]], plan: list[int]) -> list[dict[str, Any]]:
    """Force knowledge_point_id from plan slot index (Express GPT parity)."""
    out: list[dict[str, Any]] = []
    for i, q in enumerate(questions):
        q2 = dict(q)
        if i < len(plan) and plan[i] is not None:
            q2["knowledge_point_id"] = int(plan[i])
        out.append(q2)
    return out


def _generate_and_dedupe(
    *,
    request: DiagnosticRunRequest,
    kp_list: list[dict[str, Any]],
    gen_plan: list[int],
    type_plan: list[str],
    form_plan: list[str] | None,
    avoid_metadata: list[Any],
    db_structural_keys: set[str],
    existing_hashes: set[str],
    existing_structural_keys: set[str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    ask_n = len(gen_plan)
    gen_result = generate_mcq_batch(
        lang=request.lang,
        num_questions=ask_n,
        student_profile=request.student_profile,
        knowledge_points=kp_list,
        knowledge_point_ids_plan=gen_plan,
        grade_guidance=request.grade_guidance,
        retrieval_snippets=request.retrieval_snippets,
        avoid_metadata=avoid_metadata,
        feedback_context=request.feedback_context,
        question_types_plan=type_plan,
        question_forms_plan=form_plan,
    )
    raw_questions = [ensure_content_hash(q) for q in gen_result.get("questions", [])]
    hashes = [q["content_options_hash"] for q in raw_questions if q.get("content_options_hash")]
    db_hashes: set[str] = set()
    if request.check_db_hashes and hashes:
        try:
            db_hashes = fetch_hashes_in_db(hashes)
        except Exception:
            db_hashes = set()

    deduped = dedupe_questions(
        raw_questions,
        existing_hashes=existing_hashes,
        db_hashes=db_hashes,
        existing_structural_keys=existing_structural_keys,
        db_structural_keys=db_structural_keys,
    )
    return deduped["accepted"], deduped.get("rejected", []), gen_result


def run_diagnostic_run(request: DiagnosticRunRequest) -> DiagnosticRunResponse:
    run_id = str(uuid.uuid4())
    kp_list = [kp.model_dump() for kp in request.kp_list]
    num = max(1, min(20, request.num_questions))

    kp_ids = [int(kp["id"]) for kp in kp_list if kp.get("id") is not None]
    usage_counts: dict[int, int] = {}
    if request.use_db_planner and request.student_user_ids and request.grade_id and request.subject_id:
        try:
            usage_counts = fetch_kp_usage_counts(
                request.student_user_ids, request.grade_id, request.subject_id, kp_ids
            )
        except Exception:
            usage_counts = {}

    ask_n = num + 5
    avoid_metadata: list[Any] = list(request.avoid_metadata or [])
    db_structural_keys: set[str] = set()
    if request.grade_id and request.subject_id:
        try:
            global_avoid = fetch_global_avoid_metadata(request.grade_id, request.subject_id, limit=20)
            seen = {json_dumps_key(m) for m in avoid_metadata}
            for m in global_avoid:
                k = json_dumps_key(m)
                if k in seen:
                    continue
                seen.add(k)
                avoid_metadata.append(m)
        except Exception:
            pass
        try:
            db_structural_keys = fetch_structural_keys_in_db(request.grade_id, request.subject_id)
        except Exception:
            db_structural_keys = set()

    if avoid_metadata:
        ask_n = num + 10

    force_figs = should_force_figure_coverage(
        subject_code=request.subject_code,
        student_profile=request.student_profile,
    )
    plan, gen_plan = build_coverage_and_gen_plan(
        kp_list,
        num,
        ask_n,
        kp_usage_counts=usage_counts or None,
        force_figure_coverage=force_figs,
    )
    # Form agent: one vertical slot and one area slot when both KPs exist.
    plan, forms = plan_question_forms(
        kp_list, plan, force_vertical_and_area=force_figs
    )
    gen_plan = list(plan) + list(gen_plan[len(plan) :])
    gen_forms = extend_forms_for_extra_slots(forms, gen_plan, kp_list)
    rationale = plan_rationale(plan, kp_list)

    feedback_context = dict(request.feedback_context or {})
    feedback_context["lints"] = active_lints_for_prompt()
    request.feedback_context = feedback_context

    subject_code = (
        request.subject_code
        or str((request.meta or {}).get("subjectCode") or "")
        or str((request.student_profile or {}).get("subject_code") or "")
    )
    coverage_types = list(request.question_types_plan) if request.question_types_plan else build_question_type_plan(
        num, subject_code
    )
    if len(coverage_types) < num:
        coverage_types = coverage_types + ["mcq"] * (num - len(coverage_types))
    coverage_types = coverage_types[:num]
    extra_types = build_question_type_plan(ask_n - num, subject_code) if ask_n > num else []
    gen_types = list(coverage_types) + list(extra_types)
    if len(gen_types) < len(gen_plan):
        gen_types = gen_types + ["mcq"] * (len(gen_plan) - len(gen_types))
    gen_types = gen_types[: len(gen_plan)]

    accepted, rejected, gen_result = _generate_and_dedupe(
        request=request,
        kp_list=kp_list,
        gen_plan=gen_plan,
        type_plan=gen_types,
        form_plan=gen_forms,
        avoid_metadata=avoid_metadata,
        db_structural_keys=db_structural_keys,
        existing_hashes=set(),
        existing_structural_keys=set(),
    )
    dedupe_rejected = len(rejected)
    slots, leftovers = fill_type_slots(accepted, coverage_types)

    # One regenerate pass for empty slots, asking for each slot's KP and type (FS-20261024 AC-3).
    empty = [i for i, s in enumerate(slots) if s is None]
    if empty and plan:
        extra = empty[: min(5, len(empty))]
        regen_plan = [plan[i] for i in empty + extra]
        regen_types = [coverage_types[i] for i in empty + extra]
        regen_forms = [forms[i] for i in empty + extra if i < len(forms)]
        seen = [s for s in slots if s is not None] + leftovers
        existing_hashes = {q["content_options_hash"] for q in seen if q.get("content_options_hash")}
        existing_struct: set[str] = set()
        for q in seen:
            sk = compute_metadata_structural_key(q.get("metadata"))
            if sk:
                existing_struct.add(sk)

        more_accepted, more_rejected, regen_result = _generate_and_dedupe(
            request=request,
            kp_list=kp_list,
            gen_plan=regen_plan,
            type_plan=regen_types,
            form_plan=regen_forms,
            avoid_metadata=avoid_metadata,
            db_structural_keys=db_structural_keys,
            existing_hashes=existing_hashes,
            existing_structural_keys=existing_struct,
        )
        slots, more_leftovers = fill_type_slots(more_accepted, coverage_types, slots)
        leftovers = leftovers + more_leftovers
        dedupe_rejected += len(more_rejected)
        if not gen_result.get("lesson") and regen_result.get("lesson"):
            gen_result = {**gen_result, "lesson": regen_result.get("lesson")}

    slots = fill_remaining_any_type(slots, leftovers)
    # Do NOT fall back to raw_questions — that re-introduces near-duplicates.
    questions = align_questions_to_plan([s for s in slots if s is not None], plan)

    quality = run_diagnostic_quality(
        QualityRunRequest(
            questions=questions,
            kp_list=request.kp_list,
            lang=request.lang,
            knowledge_point_ids_plan=plan,
            grade_guidance=request.grade_guidance,
            meta=request.meta,
            max_refine_rounds=request.max_refine_rounds,
            enable_refine=request.enable_refine,
        )
    )

    refined = align_questions_to_plan(quality.questions or questions, plan)
    final_questions: list[dict[str, Any]] = []
    for i, q in enumerate(refined):
        original = questions[i] if i < len(questions) else None
        t = classify_question_shape(q)
        # A refine that changes the item's shape (e.g. adds choices to a grid-in) is discarded.
        if original is not None and t != classify_question_shape(original):
            q, t = original, classify_question_shape(original)
        if t is None:
            continue
        final_questions.append(stamp_type(q, t))
    final_questions = drop_mental_strategy_questions(final_questions)
    final_questions = stamp_figures_on_questions(final_questions, kp_list, forms)
    persisted_ids: list[int | None] = []
    if request.persist and request.grade_id and request.subject_id:
        updated: list[dict[str, Any]] = []
        for q in final_questions:
            try:
                q2 = ensure_content_hash(dict(q))
                pid = persist_question(q2, grade_id=request.grade_id, subject_id=request.subject_id)
                persisted_ids.append(pid)
                if pid is not None:
                    q2["id"] = pid
                updated.append(q2)
            except Exception:
                persisted_ids.append(None)
                updated.append(dict(q))
        final_questions = updated

    lesson = gen_result.get("lesson") or {}
    return DiagnosticRunResponse(
        run_id=run_id,
        status="ok" if final_questions else "empty",
        knowledge_point_ids_plan=plan,
        plan_rationale=rationale,
        lesson=lesson,
        questions=final_questions,
        quality_batch_id=quality.batch_id,
        quality_batch=quality.batch,
        quality_rows=quality.rows,
        refine_rounds=quality.refine_rounds,
        dedupe_rejected=dedupe_rejected,
        persisted_ids=persisted_ids if request.persist else [],
    )


def json_dumps_key(m: Any) -> str:
    import json

    try:
        return json.dumps(m, sort_keys=True, ensure_ascii=False, default=str)
    except Exception:
        return str(m)
