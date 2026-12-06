"""Server-side figure validation + synthesis when the LLM omits metadata.figure."""

from __future__ import annotations

import re
from typing import Any


def _finite(n: Any) -> bool:
    try:
        return isinstance(n, (int, float)) and n == n and abs(n) != float("inf")
    except Exception:
        return False


def parse_figure(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    kind = str(raw.get("kind") or "").strip().lower()
    if kind == "vertical_arith":
        try:
            top = float(raw.get("top"))
            bottom = float(raw.get("bottom"))
        except (TypeError, ValueError):
            return None
        op = str(raw.get("op") or "").strip()
        if not _finite(top) or not _finite(bottom) or op not in ("+", "-"):
            return None
        out: dict[str, Any] = {
            "kind": "vertical_arith",
            "top": top,
            "bottom": bottom,
            "op": op,
            "show_result": bool(raw.get("show_result")),
        }
        if raw.get("result") is not None:
            try:
                r = float(raw.get("result"))
                if _finite(r):
                    out["result"] = r
            except (TypeError, ValueError):
                pass
        if raw.get("unit") is not None:
            out["unit"] = str(raw.get("unit"))
        return out
    if kind in ("rectangle", "square"):
        try:
            length = float(raw.get("length") if raw.get("length") is not None else raw.get("side"))
            width = float(raw.get("width") if raw.get("width") is not None else raw.get("side"))
        except (TypeError, ValueError):
            return None
        if not _finite(length) or not _finite(width) or length <= 0 or width <= 0:
            return None
        return {
            "kind": "square" if kind == "square" else "rectangle",
            "length": length,
            "width": width,
            "unit": str(raw.get("unit") or "cm"),
            **({"label": str(raw["label"])} if raw.get("label") is not None else {}),
        }
    if kind == "triangle":
        try:
            base = float(raw.get("base"))
            height = float(raw.get("height"))
        except (TypeError, ValueError):
            return None
        if not _finite(base) or not _finite(height) or base <= 0 or height <= 0:
            return None
        return {
            "kind": "triangle",
            "base": base,
            "height": height,
            "unit": str(raw.get("unit") or "cm"),
            **({"label": str(raw["label"])} if raw.get("label") is not None else {}),
        }
    if kind == "circle":
        try:
            if raw.get("radius") is not None:
                radius = float(raw.get("radius"))
            elif raw.get("diameter") is not None:
                radius = float(raw.get("diameter")) / 2.0
            else:
                return None
        except (TypeError, ValueError):
            return None
        if not _finite(radius) or radius <= 0:
            return None
        return {
            "kind": "circle",
            "radius": radius,
            "unit": str(raw.get("unit") or "cm"),
            **({"label": str(raw["label"])} if raw.get("label") is not None else {}),
        }
    return None


def _kp_is_column_add_sub(kp: dict[str, Any] | None) -> bool:
    if not kp:
        return False
    blob = f"{kp.get('name_cn') or ''} {kp.get('name_en') or ''} {kp.get('name') or ''}"
    low = blob.lower()
    # Not bare "竖式/规范" algorithm KPs (place value, mixed ops, etc.).
    if "1000以内的减法" in blob or "subtraction within 1000" in low:
        return True
    if "三位数加减" in blob:
        return True
    return bool(
        re.search(r"three-digit.*(add|sub)|3-digit add/sub|column.*(add|sub)", low)
    )


def _kp_is_perimeter_area(kp: dict[str, Any] | None) -> bool:
    if not kp:
        return False
    blob = f"{kp.get('name_cn') or ''} {kp.get('name_en') or ''} {kp.get('name') or ''}"
    low = blob.lower()
    return ("周长与面积" in blob) or ("perimeter & area" in low) or ("perimeter and area" in low)


def _read_nums(meta: dict[str, Any]) -> list[float]:
    nums = meta.get("nums") if isinstance(meta.get("nums"), list) else []
    out: list[float] = []
    for x in nums:
        try:
            n = float(x)
        except (TypeError, ValueError):
            continue
        if _finite(n):
            out.append(n)
    return out


def _arith_op(meta: dict[str, Any]) -> str | None:
    """+ or - only. Division, multiplication, and unknown types are not column ops."""
    typ = str(meta.get("type") or "").lower().strip()
    if typ in ("subtraction", "subtract", "sub", "-") or typ.startswith("sub"):
        return "-"
    if typ in ("addition", "add", "+"):
        return "+"
    return None


def _is_three_digit_pair(nums: list[float]) -> bool:
    if len(nums) < 2:
        return False
    for n in nums[:2]:
        if not _finite(n) or n != int(n):
            return False
        if not (100 <= abs(int(n)) <= 999):
            return False
    return True


def _is_within_1000_subtraction_pair(nums: list[float]) -> bool:
    if len(nums) < 2:
        return False
    top, bottom = nums[0], nums[1]
    if not _finite(top) or not _finite(bottom) or top != int(top) or bottom != int(bottom):
        return False
    if not (0 <= int(top) <= 1000 and 0 <= int(bottom) <= 1000):
        return False
    return int(top) >= int(bottom)


def _kp_is_subtraction_within_1000(kp: dict[str, Any] | None) -> bool:
    if not kp:
        return False
    blob = f"{kp.get('name_cn') or ''} {kp.get('name_en') or ''}"
    return ("1000以内的减法" in blob) or ("subtraction within 1000" in blob.lower())


def _synthesize_vertical(meta: dict[str, Any], *, force_sub: bool = False) -> dict[str, Any] | None:
    nums = _read_nums(meta)
    if force_sub:
        if _arith_op(meta) == "+":
            return None
        if not _is_within_1000_subtraction_pair(nums):
            return None
        out: dict[str, Any] = {
            "kind": "vertical_arith",
            "top": nums[0],
            "bottom": nums[1],
            "op": "-",
            "show_result": False,
        }
        if meta.get("unit") is not None:
            out["unit"] = str(meta.get("unit"))
        return out
    op = _arith_op(meta)
    if op is None or not _is_three_digit_pair(nums):
        return None
    out = {
        "kind": "vertical_arith",
        "top": nums[0],
        "bottom": nums[1],
        "op": op,
        "show_result": False,
    }
    if meta.get("unit") is not None:
        out["unit"] = str(meta.get("unit"))
    return out


def _synthesize_area(meta: dict[str, Any]) -> dict[str, Any] | None:
    nums = _read_nums(meta)
    typ = str(meta.get("type") or "").lower()
    shape = str(meta.get("shape") or "").lower()
    unit = str(meta.get("unit") or "cm")
    if typ == "triangle" or shape == "triangle":
        if len(nums) >= 2 and nums[0] > 0 and nums[1] > 0:
            return {"kind": "triangle", "base": nums[0], "height": nums[1], "unit": unit}
        return None
    if len(nums) >= 2 and nums[0] > 0 and nums[1] > 0:
        a, b = nums[0], nums[1]
        if a == b:
            return {"kind": "square", "length": a, "width": b, "unit": unit}
        return {"kind": "rectangle", "length": max(a, b), "width": min(a, b), "unit": unit}
    if len(nums) == 1 and nums[0] > 0:
        return {"kind": "square", "length": nums[0], "width": nums[0], "unit": unit}
    return None


def ensure_question_figure(
    q: dict[str, Any],
    *,
    kp_row: dict[str, Any] | None = None,
    form: str | None = None,
) -> dict[str, Any]:
    """Apply the Form agent's presentation. Drop illegal vertical figures."""
    if not isinstance(q, dict):
        return q
    meta = dict(q.get("metadata") or {}) if isinstance(q.get("metadata"), dict) else {}
    from app.agents.form_planner import FORM_AREA, FORM_PLAIN, FORM_VERTICAL, form_for_kp

    chosen = form or meta.get("form") or form_for_kp(kp_row)
    want_vertical = chosen == FORM_VERTICAL or (form is None and _kp_is_column_add_sub(kp_row))
    want_area = chosen == FORM_AREA or (form is None and not want_vertical and _kp_is_perimeter_area(kp_row))

    existing = parse_figure(meta.get("figure"))
    force_sub = _kp_is_subtraction_within_1000(kp_row)
    if want_vertical:
        fig = _synthesize_vertical(meta, force_sub=force_sub)
        if fig is None and not force_sub and existing and existing.get("kind") == "vertical_arith":
            # Keep a model figure only when the operation and digits are legal.
            op = _arith_op(meta)
            nums = _read_nums(meta) or [existing.get("top"), existing.get("bottom")]
            if op and _is_three_digit_pair([float(n) for n in nums if n is not None]):
                existing["op"] = op
                fig = existing
        if fig is not None:
            meta["figure"] = fig
        else:
            meta.pop("figure", None)
        meta["form"] = FORM_VERTICAL
    elif want_area:
        if existing and existing.get("kind") in ("rectangle", "square", "triangle", "circle"):
            meta["figure"] = existing
        else:
            fig = _synthesize_area(meta)
            if fig is not None:
                meta["figure"] = fig
            else:
                meta.pop("figure", None)
        meta["form"] = FORM_AREA
    else:
        # plain / formula / chart: never keep a column figure.
        if existing and existing.get("kind") == "vertical_arith":
            meta.pop("figure", None)
        elif existing:
            meta["figure"] = existing
        meta["form"] = chosen if chosen else FORM_PLAIN

    q["metadata"] = meta
    return q


def stamp_figures_on_questions(
    questions: list[dict[str, Any]],
    kp_list: list[dict[str, Any]],
    forms: list[str] | None = None,
) -> list[dict[str, Any]]:
    by_id = {
        int(kp["id"]): kp
        for kp in (kp_list or [])
        if kp and kp.get("id") is not None
    }
    out: list[dict[str, Any]] = []
    form_list = list(forms or [])
    for i, q in enumerate(questions or []):
        if not isinstance(q, dict):
            out.append(q)
            continue
        kid = q.get("knowledge_point_id")
        try:
            kid_i = int(kid) if kid is not None else None
        except (TypeError, ValueError):
            kid_i = None
        slot_form = form_list[i] if i < len(form_list) else None
        out.append(
            ensure_question_figure(
                dict(q),
                kp_row=by_id.get(kid_i) if kid_i is not None else None,
                form=slot_form,
            )
        )
    return out
