"""Lint agent: turn every feedback comment into a durable generation rule.

Seed rules are always on. Database rows are additive; a missing DATABASE_URL
does not drop the seeds.
"""

from __future__ import annotations

import os
import re
from typing import Any

SEED_LINTS: list[dict[str, str]] = [
    {
        "rule": "vertical_arith only for addition or subtraction of two integers from 100 to 999; op is + for addition and - for subtraction.",
        "scope": "math",
        "source": "seed",
    },
    {
        "rule": "Never attach a vertical arithmetic figure to division, multiplication, fractions, or items that are not two 3-digit integers.",
        "scope": "math",
        "source": "seed",
    },
    {
        "rule": "Perimeter and area items use an area figure (rectangle, square, or triangle), not a vertical arithmetic figure.",
        "scope": "math",
        "source": "seed",
    },
    {
        "rule": "G3 and G4 math diagnostics include one 3-digit column add/sub item and one perimeter/area item when those knowledge points exist.",
        "scope": "math:G3-G4",
        "source": "seed",
    },
    {
        "rule": "Never ask what mental strategy, estimate, or rounding method to use. Ask for the exact numeric result, including on algorithm and 口算 knowledge points.",
        "scope": "math",
        "source": "seed",
    },
]

_SKIP_COMMENT = re.compile(r"^\s*$")


def _clean(text: Any) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    return s[:240]


def lint_from_feedback(
    *,
    comment: Any,
    category: Any = None,
    feedback_id: Any = None,
    knowledge_point_id: Any = None,
    grade_id: Any = None,
    subject_id: Any = None,
) -> dict[str, Any] | None:
    """One lint per non-empty comment. Dismissed opinions are still collected."""
    rule = _clean(comment)
    if _SKIP_COMMENT.match(rule) or len(rule) < 4:
        return None
    scope_bits = ["feedback"]
    if grade_id is not None:
        scope_bits.append(f"grade:{grade_id}")
    if subject_id is not None:
        scope_bits.append(f"subject:{subject_id}")
    if knowledge_point_id is not None:
        scope_bits.append(f"kp:{knowledge_point_id}")
    return {
        "rule": rule,
        "scope": " ".join(scope_bits),
        "source": "feedback",
        "source_id": None if feedback_id is None else str(feedback_id),
        "category": str(category or "other"),
        "enabled": True,
    }


def merge_lints(*groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for group in groups:
        for row in group or []:
            rule = _clean(row.get("rule") if isinstance(row, dict) else "")
            if len(rule) < 4 or rule.casefold() in seen:
                continue
            seen.add(rule.casefold())
            item = dict(row)
            item["rule"] = rule
            out.append(item)
    return out


def seed_lints() -> list[dict[str, Any]]:
    return [dict(row) for row in SEED_LINTS]


def ensure_lint_table(cur: Any) -> None:
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS generation_lints (
            id SERIAL PRIMARY KEY,
            rule TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'all',
            source TEXT NOT NULL DEFAULT 'feedback',
            source_id TEXT,
            category TEXT,
            enabled BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )
    cur.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS generation_lints_rule_uniq
        ON generation_lints (rule)
        """
    )


def save_lints(lints: list[dict[str, Any]]) -> int:
    """Insert new rules. Returns count attempted. No-ops when DB is unavailable."""
    rows = [row for row in (lints or []) if isinstance(row, dict) and _clean(row.get("rule"))]
    if not rows or os.getenv("PYTEST_CURRENT_TEST"):
        return 0
    try:
        from app.workers.persist import db_connection
    except Exception:
        return 0
    try:
        with db_connection() as conn:
            with conn.cursor() as cur:
                ensure_lint_table(cur)
                for row in rows:
                    cur.execute(
                        """
                        INSERT INTO generation_lints (rule, scope, source, source_id, category, enabled)
                        VALUES (%s, %s, %s, %s, %s, TRUE)
                        ON CONFLICT (rule) DO NOTHING
                        """,
                        (
                            _clean(row.get("rule")),
                            str(row.get("scope") or "all")[:200],
                            str(row.get("source") or "feedback")[:40],
                            None if row.get("source_id") is None else str(row.get("source_id"))[:80],
                            None if row.get("category") is None else str(row.get("category"))[:40],
                        ),
                    )
        return len(rows)
    except Exception:
        return 0


def load_stored_lints(*, limit: int = 40) -> list[dict[str, Any]]:
    if os.getenv("PYTEST_CURRENT_TEST"):
        return []
    try:
        from psycopg2.extras import RealDictCursor

        from app.workers.persist import db_connection
    except Exception:
        return []
    try:
        with db_connection() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                ensure_lint_table(cur)
                cur.execute(
                    """
                    SELECT rule, scope, source, source_id, category
                    FROM generation_lints
                    WHERE enabled = TRUE
                    ORDER BY id DESC
                    LIMIT %s
                    """,
                    (max(1, min(100, limit)),),
                )
                return [dict(row) for row in cur.fetchall()]
    except Exception:
        return []


def active_lints_for_prompt(*, limit: int = 40) -> list[dict[str, Any]]:
    """Seeds first, then stored feedback lints. Safe without a database."""
    return merge_lints(seed_lints(), load_stored_lints(limit=limit))
