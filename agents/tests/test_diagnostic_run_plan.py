from __future__ import annotations

from unittest.mock import patch

from app.models import DiagnosticRunRequest, KnowledgePoint
from app.orchestrators.diagnostic_run import (
    align_questions_to_plan,
    build_coverage_and_gen_plan,
    run_diagnostic_run,
)


def _kp_list(n: int = 5) -> list[dict]:
    return [
        {
            "id": i,
            "name_en": f"KP{i}",
            "name_cn": f"知识点{i}",
            "description": f"desc {i}",
        }
        for i in range(1, n + 1)
    ]


def test_gen_plan_extends_coverage_plan():
    kps = _kp_list(6)
    coverage, gen = build_coverage_and_gen_plan(kps, num=4, ask_n=9)
    assert len(coverage) == 4
    assert len(gen) == 9
    assert gen[:4] == coverage


def test_final_questions_kp_match_plan():
    plan = [3, 1, 2, 4]
    questions = [
        {"knowledge_point_id": 99, "content_en": "a"},
        {"knowledge_point_id": 88, "content_en": "b"},
        {"knowledge_point_id": 77, "content_en": "c"},
    ]
    aligned = align_questions_to_plan(questions, plan)
    assert [q["knowledge_point_id"] for q in aligned] == [3, 1, 2]


def _fake_question(i: int, kp: int, *, duplicate_hash: bool = False) -> dict:
    h = "duphash" if duplicate_hash else f"hash-{i}"
    return {
        "type": "mcq",
        "content_en": f"Q{i}?",
        "content_cn": f"题{i}?",
        "options": {
            "en": ["A", "B", "C", "D"],
            "zh": ["甲", "乙", "丙", "丁"],
        },
        "answer_en": "A",
        "answer_cn": "甲",
        "explanation_en": "because",
        "explanation_cn": "因为",
        "knowledge_point_id": kp,
        "content_options_hash": h,
        "metadata": {"type": "addition", "nums": [i, 1]},
    }


def test_regenerate_when_short_after_dedupe():
    kps = [KnowledgePoint(**kp) for kp in _kp_list(4)]
    call_count = {"n": 0}

    def fake_generate(**kwargs):
        call_count["n"] += 1
        plan = kwargs.get("knowledge_point_ids_plan") or []
        if call_count["n"] == 1:
            # First pass: all collide on same hash → only 1 unique after dedupe
            qs = [_fake_question(i, plan[i] if i < len(plan) else 1, duplicate_hash=True) for i in range(len(plan))]
            return {"questions": qs, "lesson": {}}
        # Second pass: unique hashes for remaining slots
        qs = [_fake_question(100 + i, plan[i] if i < len(plan) else 1) for i in range(len(plan))]
        return {"questions": qs, "lesson": {}}

    def fake_quality(req):
        class R:
            batch_id = "b"
            batch = {}
            rows = []
            refine_rounds = 0
            questions = list(req.questions)

        return R()

    req = DiagnosticRunRequest(
        num_questions=3,
        kp_list=kps,
        lang="en",
        check_db_hashes=False,
        use_db_planner=False,
        persist=False,
        enable_refine=False,
        max_refine_rounds=0,
    )

    with (
        patch("app.orchestrators.diagnostic_run.generate_mcq_batch", side_effect=fake_generate),
        patch("app.orchestrators.diagnostic_run.run_diagnostic_quality", side_effect=fake_quality),
        patch("app.orchestrators.diagnostic_run.fetch_global_avoid_metadata", return_value=[]),
        patch("app.orchestrators.diagnostic_run.fetch_structural_keys_in_db", return_value=set()),
        patch("app.orchestrators.diagnostic_run.fetch_hashes_in_db", return_value=set()),
    ):
        result = run_diagnostic_run(req)

    assert call_count["n"] == 2
    assert len(result.questions) == 3
    plan = result.knowledge_point_ids_plan
    assert len(plan) == 3
    for i, q in enumerate(result.questions):
        assert int(q["knowledge_point_id"]) == int(plan[i])


def _fake_grid(i: int, kp: int) -> dict:
    return {
        "type": "grid_in",
        "content_en": f"G{i}?",
        "content_cn": f"填{i}?",
        "options": None,
        "answer_en": str(10 + i),
        "answer_cn": str(10 + i),
        "explanation_en": "because",
        "explanation_cn": "因为",
        "knowledge_point_id": kp,
        "content_options_hash": f"grid-{i}",
        "metadata": {"type": "grid", "nums": [i, 2]},
    }


def _run_math(fake_generate, fake_quality):
    kps = [KnowledgePoint(**kp) for kp in _kp_list(4)]
    req = DiagnosticRunRequest(
        num_questions=5,
        kp_list=kps,
        lang="en",
        subject_code="math",
        check_db_hashes=False,
        use_db_planner=False,
        persist=False,
        enable_refine=False,
        max_refine_rounds=0,
    )
    with (
        patch("app.orchestrators.diagnostic_run.generate_mcq_batch", side_effect=fake_generate),
        patch("app.orchestrators.diagnostic_run.run_diagnostic_quality", side_effect=fake_quality),
        patch("app.orchestrators.diagnostic_run.fetch_global_avoid_metadata", return_value=[]),
        patch("app.orchestrators.diagnostic_run.fetch_structural_keys_in_db", return_value=set()),
        patch("app.orchestrators.diagnostic_run.fetch_hashes_in_db", return_value=set()),
    ):
        return run_diagnostic_run(req)


def _passthrough_quality(req):
    class R:
        batch_id = "b"
        batch = {}
        rows = []
        refine_rounds = 0
        questions = list(req.questions)

    return R()


def test_math_mix_is_four_mcq_one_grid_even_when_grid_items_come_first():
    def fake_generate(**kwargs):
        plan = kwargs.get("knowledge_point_ids_plan") or []
        qs = []
        for i in range(len(plan)):
            # Grid-ins land at indices 1 and 2; the planned grid slot (4) holds an MCQ.
            qs.append(_fake_grid(i, plan[i]) if i in (1, 2) else _fake_question(i, plan[i]))
        return {"questions": qs, "lesson": {}}

    result = _run_math(fake_generate, _passthrough_quality)
    types = [q["type"] for q in result.questions]
    assert types == ["mcq", "mcq", "mcq", "mcq", "grid_in"]
    for q in result.questions[:4]:
        assert q["options"] and len(q["options"]["en"]) == 4
    assert result.questions[4]["options"] is None


def test_refine_that_adds_choices_to_grid_in_is_discarded():
    def fake_generate(**kwargs):
        plan = kwargs.get("knowledge_point_ids_plan") or []
        qs = [_fake_grid(i, plan[i]) if i == 4 else _fake_question(i, plan[i]) for i in range(len(plan))]
        return {"questions": qs, "lesson": {}}

    def adding_choices_quality(req):
        class R:
            batch_id = "b"
            batch = {}
            rows = []
            refine_rounds = 1
            questions = [
                {**q, "options": {"en": ["1", "2", "3", "14"], "zh": ["1", "2", "3", "14"]}}
                if q.get("type") == "grid_in"
                else q
                for q in req.questions
            ]

        return R()

    result = _run_math(fake_generate, adding_choices_quality)
    assert [q["type"] for q in result.questions] == ["mcq", "mcq", "mcq", "mcq", "grid_in"]
    assert result.questions[4]["options"] is None
