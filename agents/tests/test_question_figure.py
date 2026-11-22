from app.agents.planner import (
    ensure_figure_coverage_in_plan,
    is_figure_coverage_kp,
    should_force_figure_coverage,
)
from app.workers.question_figure import ensure_question_figure, stamp_figures_on_questions


def test_ensure_figure_coverage_injects():
    kps = [
        {"id": 1, "name_cn": "乘法", "name_en": "Multiplication"},
        {"id": 2, "name_cn": "除法", "name_en": "Division"},
        {"id": 4312, "name_cn": "三位数加减（竖式）", "name_en": "Three-digit add/sub (column)"},
        {"id": 99, "name_cn": "周长与面积：基础", "name_en": "Perimeter & area: basics"},
    ]
    plan = ensure_figure_coverage_in_plan([1, 2, 1, 2, 1], kps, enabled=True)
    assert any(is_figure_coverage_kp(next(k for k in kps if k["id"] == kid)) for kid in plan)
    assert plan[-1] in (4312, 99)


def test_should_force_only_math_g3_g4():
    assert should_force_figure_coverage(subject_code="math", grade_code="G3") is True
    assert should_force_figure_coverage(subject_code="english", grade_code="G3") is False


def test_synthesize_vertical_and_area():
    q = ensure_question_figure(
        {"metadata": {"type": "addition", "nums": [301, 159]}},
        kp_row={"name_cn": "三位数加减（竖式）", "name_en": "column"},
    )
    assert q["metadata"]["figure"]["kind"] == "vertical_arith"
    assert q["metadata"]["figure"]["top"] == 301

    q2 = ensure_question_figure(
        {"metadata": {"type": "geometry", "nums": [7, 4]}},
        kp_row={"name_cn": "周长与面积：基础", "name_en": "Perimeter & area"},
    )
    assert q2["metadata"]["figure"]["kind"] == "rectangle"


def test_stamp_preserves_existing():
    qs = stamp_figures_on_questions(
        [
            {
                "knowledge_point_id": 99,
                "metadata": {
                    "type": "geometry",
                    "nums": [6, 4],
                    "figure": {"kind": "triangle", "base": 6, "height": 4, "unit": "cm"},
                },
            }
        ],
        [{"id": 99, "name_cn": "周长与面积：基础", "name_en": "Perimeter & area"}],
    )
    assert qs[0]["metadata"]["figure"]["kind"] == "triangle"
