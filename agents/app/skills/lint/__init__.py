"""Lint skill: remembered traits plus stored feedback rules, by category."""

from __future__ import annotations

from typing import Any

from app.memory.question_traits import memory_lints, traits_by_category

SKILL_ID = "lint"


def skill_lints() -> list[dict[str, Any]]:
    return memory_lints()


def skill_lints_by_category() -> dict[str, list[dict[str, Any]]]:
    return traits_by_category()
