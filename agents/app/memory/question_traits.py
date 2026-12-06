"""Remembered question traits the product must not generate.

This is runtime memory for the lint skill. Tests assert it; they do not own it.
Each row is one trait the user has already required. New traits get a category
here, then the lint agent can store a feedback copy in generation_lints.
"""

from __future__ import annotations

from typing import Any

# Categories are stable ids. scope is what the generator prompt already uses.
TRAITS: list[dict[str, str]] = [
    {
        "category": "math.stem",
        "scope": "math",
        "source": "memory",
        "rule": "Never ask what mental strategy, estimate, or rounding method to use. Ask for the exact numeric result, including on algorithm and 口算 knowledge points.",
    },
    {
        "category": "math.figure",
        "scope": "math",
        "source": "memory",
        "rule": "vertical_arith only for addition or subtraction of two integers from 100 to 999; op is + for addition and - for subtraction.",
    },
    {
        "category": "math.figure",
        "scope": "math",
        "source": "memory",
        "rule": "Never attach a vertical arithmetic figure to division, multiplication, fractions, or items that are not two 3-digit integers.",
    },
    {
        "category": "math.figure",
        "scope": "math",
        "source": "memory",
        "rule": "Perimeter and area items use an area figure (rectangle, square, or triangle), not a vertical arithmetic figure.",
    },
    {
        "category": "math.coverage",
        "scope": "math:G3-G4",
        "source": "memory",
        "rule": "G3 and G4 math diagnostics include one 3-digit column add/sub item and one perimeter/area item when those knowledge points exist.",
    },
]


def memory_lints() -> list[dict[str, Any]]:
    return [dict(row) for row in TRAITS]


def traits_by_category() -> dict[str, list[dict[str, Any]]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in memory_lints():
        grouped.setdefault(str(row["category"]), []).append(row)
    return grouped
