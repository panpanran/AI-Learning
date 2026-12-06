"""Drop items that ask for a mental strategy instead of the exact number."""

from __future__ import annotations

import re
from typing import Any

_STRATEGY = re.compile(
    r"mental\s+strategy|what(?:'s| is) the\s+.{0,60}strategy|"
    r"心算策略|心算方法|口算策略|口算技巧|口算方法|"
    r"用什么(?:方法|策略)|哪种(?:方法|策略)|什么策略",
    re.IGNORECASE,
)

# Grade 3 has no estimation or rounding. Do not match the word "around".
_ESTIMATE = re.compile(
    r"\bestimat(?:e|es|ed|ion|ions)\b|\brounding\b|"
    r"round(?:ing|ed|s)?\s+.{0,48}\bnearest\b|"
    r"\bnearest\s+(?:ten|hundred|thousand)\b|"
    r"估算|四舍五入|近似值|取近似",
    re.IGNORECASE,
)
_ESTIMATE_CONTEXT = re.compile(r"\bestimat|\brounding\b|四舍五入|估算", re.IGNORECASE)


def _content_text(q: dict[str, Any]) -> str:
    return "\n".join(str(q.get(key) or "") for key in ("content_en", "content_cn", "content"))


def is_estimate_or_rounding_question(q: dict[str, Any] | None) -> bool:
    if not isinstance(q, dict):
        return False
    if _ESTIMATE.search(_content_text(q)):
        return True
    meta = q.get("metadata") if isinstance(q.get("metadata"), dict) else {}
    ctx = " ".join(str(meta.get(key) or "") for key in ("context", "type"))
    return bool(_ESTIMATE_CONTEXT.search(ctx))


def is_mental_strategy_question(q: dict[str, Any] | None) -> bool:
    if not isinstance(q, dict):
        return False
    text = "\n".join(
        str(q.get(key) or "")
        for key in ("content_en", "content_cn", "content", "explanation_en", "explanation_cn")
    )
    return bool(_STRATEGY.search(text)) or is_estimate_or_rounding_question(q)


def drop_mental_strategy_questions(questions: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    return [q for q in (questions or []) if not is_mental_strategy_question(q)]
