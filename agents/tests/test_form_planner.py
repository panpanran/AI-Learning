from app.agents.form_planner import FORM_AREA, FORM_PLAIN, FORM_VERTICAL, plan_question_forms


def _kps():
    return [
        {"id": 1, "name_cn": "乘法", "name_en": "Multiplication"},
        {"id": 2, "name_cn": "除法", "name_en": "Division"},
        {"id": 4312, "name_cn": "三位数加减（竖式）", "name_en": "Three-digit add/sub (column)"},
        {"id": 99, "name_cn": "周长与面积：基础", "name_en": "Perimeter & area: basics"},
    ]


def test_g3_plan_reserves_vertical_and_area():
    plan, forms = plan_question_forms(_kps(), [1, 2, 1, 2, 1], force_vertical_and_area=True)
    assert 4312 in plan
    assert 99 in plan
    assert FORM_VERTICAL in forms
    assert FORM_AREA in forms
    assert forms[plan.index(4312)] == FORM_VERTICAL
    assert forms[plan.index(99)] == FORM_AREA
    assert forms.count(FORM_PLAIN) == 3


def test_subtraction_within_1000_takes_the_vertical_slot():
    kps = _kps() + [
        {"id": 4315, "name_cn": "1000以内的减法", "name_en": "Subtraction within 1000"},
    ]
    plan, forms = plan_question_forms(kps, [1, 2, 1, 2, 1], force_vertical_and_area=True)
    assert 4315 in plan
    assert 99 in plan
    assert 4312 not in plan
    assert forms[plan.index(4315)] == FORM_VERTICAL


def test_no_force_keeps_plain_plan():
    plan, forms = plan_question_forms(_kps(), [1, 2, 1], force_vertical_and_area=False)
    assert plan == [1, 2, 1]
    assert forms == [FORM_PLAIN, FORM_PLAIN, FORM_PLAIN]
