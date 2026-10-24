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
