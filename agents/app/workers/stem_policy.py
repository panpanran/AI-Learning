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


def is_mental_strategy_question(q: dict[str, Any] | None) -> bool:
    if not isinstance(q, dict):
        return False
    text = "\n".join(
        str(q.get(key) or "")
        for key in ("content_en", "content_cn", "content", "explanation_en", "explanation_cn")
    )
    return bool(_STRATEGY.search(text))


def drop_mental_strategy_questions(questions: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    return [q for q in (questions or []) if not is_mental_strategy_question(q)]
