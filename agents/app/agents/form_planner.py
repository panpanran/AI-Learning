"""Form agent: assign how each planned question is presented.

Forms: vertical_arith | area_figure | plain | formula | chart.
Generator and figure enforcement must follow this plan. Deterministic so a
division item cannot be drawn as a plus-sign column.
"""

from __future__ import annotations

import re
from typing import Any

FORM_VERTICAL = "vertical_arith"
FORM_AREA = "area_figure"
FORM_PLAIN = "plain"
FORM_FORMULA = "formula"
FORM_CHART = "chart"

_COLUMN = re.compile(
    r"1000以内的减法|subtraction within 1000|三位数加减|three-digit.*(add|sub)|3-digit add/sub|column.*(add|sub)",
    re.I,
)
_SUB_1000 = re.compile(r"1000以内的减法|subtraction within 1000", re.I)
_AREA = re.compile(r"周长与面积|perimeter\s*&\s*area|perimeter and area", re.I)
_FORMULA = re.compile(r"公式|formula", re.I)
_CHART = re.compile(r"统计图|条形图|折线图|饼图|chart|bar graph|pie chart", re.I)


def _blob(kp: dict[str, Any] | None) -> str:
    if not kp:
        return ""
    return f"{kp.get('name_cn') or ''} {kp.get('name_en') or ''} {kp.get('name') or ''}"


def form_for_kp(kp: dict[str, Any] | None) -> str:
    blob = _blob(kp)
    if not blob:
        return FORM_PLAIN
    if _COLUMN.search(blob):
        return FORM_VERTICAL
    if _AREA.search(blob):
        return FORM_AREA
    if _CHART.search(blob):
        return FORM_CHART
    if _FORMULA.search(blob):
        return FORM_FORMULA
    return FORM_PLAIN


def _kp_by_id(kp_list: list[dict[str, Any]]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    for kp in kp_list or []:
        if kp and kp.get("id") is not None:
            out[int(kp["id"])] = kp
    return out


def _find_id(by_id: dict[int, dict[str, Any]], form: str) -> int | None:
    fallback = None
    for kid, kp in by_id.items():
        if form == FORM_VERTICAL and _SUB_1000.search(_blob(kp)):
            return kid
        if form_for_kp(kp) == form and fallback is None:
            fallback = kid
    return fallback


def plan_question_forms(
    kp_list: list[dict[str, Any]],
    plan: list[int],
    *,
    force_vertical_and_area: bool = False,
) -> tuple[list[int], list[str]]:
    """Return (plan, forms) of equal length.

    When force_vertical_and_area and both KPs exist, a pack of length >= 2
    reserves one vertical_arith slot and one area_figure slot.
    """
    by_id = _kp_by_id(kp_list)
    out = [int(x) for x in (plan or []) if x is not None]
    if not out:
        return [], []

    if force_vertical_and_area and len(out) >= 2:
        vertical_id = _find_id(by_id, FORM_VERTICAL)
        area_id = _find_id(by_id, FORM_AREA)
        forms_now = [form_for_kp(by_id.get(kid)) for kid in out]
        if vertical_id is not None and FORM_VERTICAL not in forms_now:
            out[-1] = vertical_id
            forms_now = [form_for_kp(by_id.get(kid)) for kid in out]
        if area_id is not None and FORM_AREA not in forms_now:
            # Prefer a plain slot that is not the vertical we just placed.
            idx = None
            for i, f in enumerate(forms_now):
                if f not in (FORM_VERTICAL, FORM_AREA):
                    idx = i
                    break
            if idx is None:
                idx = 0 if forms_now[-1] == FORM_VERTICAL else len(out) - 1
            out[idx] = area_id

    forms = [form_for_kp(by_id.get(kid)) for kid in out]
    return out, forms


def extend_forms_for_extra_slots(
    coverage_forms: list[str],
    gen_plan: list[int],
    kp_list: list[dict[str, Any]],
) -> list[str]:
    """Forms for the over-generate plan: coverage forms, then per extra KP."""
    by_id = _kp_by_id(kp_list)
    forms = list(coverage_forms)
    if len(gen_plan) <= len(forms):
        return forms[: len(gen_plan)]
    for kid in gen_plan[len(forms) :]:
        forms.append(form_for_kp(by_id.get(int(kid)) if kid is not None else None))
    return forms
