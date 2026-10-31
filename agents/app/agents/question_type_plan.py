from __future__ import annotations

import re
from fractions import Fraction
from typing import Any

from app.samples import extract_bilingual_options

_FULLWIDTH = str.maketrans(
    {**{chr(0xFF10 + i): str(i) for i in range(10)}, "\uff0b": "+", "\uff0d": "-", "\u2212": "-", "\uff0f": "/", "\uff0e": "."}
)
_DECIMAL = re.compile(r"^-?\d+(\.\d+)?$")


def subject_supports_grid_in(subject_code: str | None) -> bool:
    return str(subject_code or "").strip().lower() == "math"


def build_question_type_plan(num_questions: int, subject_code: str | None) -> list[str]:
    n = max(0, min(20, int(num_questions or 0)))
    plan = ["mcq"] * n
    if not subject_supports_grid_in(subject_code) or n < 5:
        return plan
    grid_count = n // 5
    for g in range(grid_count):
        idx = g * 5 + 4
        if idx < n:
            plan[idx] = "grid_in"
    return plan


def parse_rational(raw: Any) -> Fraction | None:
    """Same accepted forms as backend/lib/gridInAnswer.js parseRational."""
    s = str(raw if raw is not None else "").strip().translate(_FULLWIDTH)
    s = re.sub(r"[,\s]", "", s)
    if s.startswith("+"):
        s = s[1:]
    if not s:
        return None
    if "/" in s:
        parts = s.split("/")
        if len(parts) != 2 or not _DECIMAL.match(parts[0]) or not _DECIMAL.match(parts[1]):
            return None
        den = Fraction(parts[1])
        if den == 0:
            return None
        return Fraction(parts[0]) / den
    if not _DECIMAL.match(s):
        return None
    return Fraction(s)


def classify_question_shape(q: dict[str, Any]) -> str | None:
    """Type from the item itself: 4 bilingual options → mcq; no options + numeric answers → grid_in."""
    if not isinstance(q, dict):
        return None
    bilingual = extract_bilingual_options(q.get("options"))
    if bilingual and len(bilingual["en"]) == 4 and len(bilingual["zh"]) == 4:
        return "mcq"
    if _has_any_options(q.get("options")):
        return None
    if parse_rational(q.get("answer_en")) is not None and parse_rational(q.get("answer_cn")) is not None:
        return "grid_in"
    return None


def _has_any_options(options: Any) -> bool:
    if not options:
        return False
    if isinstance(options, list):
        return len(options) > 0
    if isinstance(options, dict):
        return any((len(v) > 0) if isinstance(v, list) else (v not in (None, "")) for v in options.values())
    return bool(str(options).strip())


def stamp_type(q: dict[str, Any], qtype: str) -> dict[str, Any]:
    out = dict(q)
    out["type"] = qtype
    out["question_type"] = qtype
    if qtype == "grid_in":
        out["options"] = None
    return out


def fill_type_slots(
    pool: list[dict[str, Any]],
    type_plan: list[str],
    slots: list[dict[str, Any] | None] | None = None,
) -> tuple[list[dict[str, Any] | None], list[dict[str, Any]]]:
    """Place each pool item into the first empty slot whose planned type matches its own shape.

    Returns (slots, leftovers). Items whose shape is invalid are dropped.
    """
    out = list(slots) if slots is not None else [None] * len(type_plan)
    leftovers: list[dict[str, Any]] = []
    for q in pool:
        t = classify_question_shape(q)
        if t is None:
            continue
        idx = next((i for i, s in enumerate(out) if s is None and type_plan[i] == t), None)
        if idx is None:
            leftovers.append(stamp_type(q, t))
            continue
        out[idx] = stamp_type(q, t)
    return out, leftovers


def fill_remaining_any_type(
    slots: list[dict[str, Any] | None], leftovers: list[dict[str, Any]]
) -> list[dict[str, Any] | None]:
    """Last resort when one type ran short: fill empty slots with leftovers of the other type."""
    rest = list(leftovers)
    out = list(slots)
    for i, s in enumerate(out):
        if s is None and rest:
            out[i] = rest.pop(0)
    return out
