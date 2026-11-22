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


def _synthesize_vertical(meta: dict[str, Any]) -> dict[str, Any] | None:
    nums = _read_nums(meta)
    if len(nums) < 2:
        return None
    typ = str(meta.get("type") or "").lower()
    op = "+"
    if typ in ("subtraction", "subtract") or "sub" in typ:
        op = "-"
    elif typ in ("addition", "add"):
        op = "+"
    elif meta.get("op") in ("+", "-"):
        op = str(meta.get("op"))
    out: dict[str, Any] = {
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
) -> dict[str, Any]:
    if not isinstance(q, dict):
        return q
    meta = dict(q.get("metadata") or {}) if isinstance(q.get("metadata"), dict) else {}
    existing = parse_figure(meta.get("figure"))
    if existing:
        meta["figure"] = existing
        q["metadata"] = meta
        return q

    # Only synthesize for the dedicated KPs (not every addition/geometry item in the pack).
    want_vertical = _kp_is_column_add_sub(kp_row)
    want_area = _kp_is_perimeter_area(kp_row)

    fig = None
    if want_vertical:
        fig = _synthesize_vertical(meta)
    if fig is None and want_area:
        fig = _synthesize_area(meta)
    if fig is not None:
        meta["figure"] = fig
        q["metadata"] = meta
    return q


def stamp_figures_on_questions(
    questions: list[dict[str, Any]],
    kp_list: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    by_id = {
        int(kp["id"]): kp
        for kp in (kp_list or [])
        if kp and kp.get("id") is not None
    }
    out: list[dict[str, Any]] = []
    for q in questions or []:
        if not isinstance(q, dict):
            out.append(q)
            continue
        kid = q.get("knowledge_point_id")
        try:
            kid_i = int(kid) if kid is not None else None
        except (TypeError, ValueError):
            kid_i = None
        out.append(ensure_question_figure(dict(q), kp_row=by_id.get(kid_i) if kid_i is not None else None))
    return out
