from fractions import Fraction

from app.agents.question_type_plan import (
    build_question_type_plan,
    classify_question_shape,
    fill_remaining_any_type,
    fill_type_slots,
    parse_rational,
    subject_supports_grid_in,
)


def _mcq(i: int) -> dict:
    return {
        "content_en": f"Q{i}",
        "options": {"en": ["1", "2", "3", "4"], "zh": ["1", "2", "3", "4"]},
        "answer_en": "1",
        "answer_cn": "1",
    }


def _grid(i: int, answer: str = "30") -> dict:
    return {"content_en": f"G{i}", "options": None, "answer_en": answer, "answer_cn": answer}


def test_math_five_is_four_mcq_one_grid():
    assert subject_supports_grid_in("math")
    assert build_question_type_plan(5, "math") == ["mcq", "mcq", "mcq", "mcq", "grid_in"]


def test_chinese_all_mcq():
    assert build_question_type_plan(5, "chinese") == ["mcq"] * 5


def test_parse_rational_forms():
    assert parse_rational("1/2") == Fraction(1, 2)
    assert parse_rational("0.5") == Fraction(1, 2)
    assert parse_rational("-3") == Fraction(-3)
    assert parse_rational("8,435") == Fraction(8435)
    assert parse_rational("90 degrees") is None
    assert parse_rational("1/0") is None


def test_classify_by_shape_not_label():
    assert classify_question_shape({**_mcq(1), "type": "grid_in"}) == "mcq"
    assert classify_question_shape({**_grid(1), "type": "mcq"}) == "grid_in"
    assert classify_question_shape(_grid(1, "Four equal sides")) is None
    assert classify_question_shape({**_mcq(1), "options": {"en": ["1", "2"], "zh": ["1", "2"]}}) is None
    # Unparseable choices must never turn a numeric-answer MCQ into a fill-in.
    assert classify_question_shape({**_mcq(1), "options": {"A": "1", "B": "2"}}) is None
    assert classify_question_shape({**_grid(1), "options": {"en": [], "zh": []}}) == "grid_in"


def test_fill_slots_puts_grid_in_last_regardless_of_order():
    plan = build_question_type_plan(5, "math")
    pool = [_mcq(0), _mcq(1), _grid(2), _grid(3), _mcq(4), _mcq(5), _mcq(6)]
    slots, leftovers = fill_type_slots(pool, plan)
    types = [s["type"] for s in slots]
    assert types == ["mcq", "mcq", "mcq", "mcq", "grid_in"]
    assert all(s["options"] for s in slots[:4])
    assert slots[4]["options"] is None
    assert [q["type"] for q in leftovers] == ["grid_in", "mcq"]


def test_fill_remaining_uses_other_type_only_when_short():
    plan = build_question_type_plan(5, "math")
    slots, leftovers = fill_type_slots([_mcq(0), _mcq(1), _mcq(2), _mcq(3), _mcq(4)], plan)
    assert slots[4] is None
    filled = fill_remaining_any_type(slots, leftovers)
    assert [s["type"] for s in filled] == ["mcq"] * 5
