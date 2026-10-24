from app.agents.question_type_plan import build_question_type_plan, subject_supports_grid_in


def test_math_five_is_four_mcq_one_grid():
    assert subject_supports_grid_in("math")
    assert build_question_type_plan(5, "math") == ["mcq", "mcq", "mcq", "mcq", "grid_in"]


def test_chinese_all_mcq():
    assert build_question_type_plan(5, "chinese") == ["mcq"] * 5
