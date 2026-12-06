from __future__ import annotations

import random
import re
from typing import Any


def build_knowledge_point_ids_plan(
    knowledge_points: list[dict[str, Any]],
    desired_count: int,
    *,
    kp_usage_counts: dict[int, int] | None = None,
) -> list[int]:
    """Select knowledge_point_id for each question slot (Phase C planner)."""
    raw_ids = [
        int(kp["id"])
        for kp in knowledge_points
        if kp.get("id") is not None
    ]
    ids = list(dict.fromkeys(raw_ids))
    m = max(0, int(desired_count) or 0)
    if not ids or not m:
        return []

    counts = kp_usage_counts or {}
    ordered = sorted(ids, key=lambda kid: (counts.get(kid, 0), random.random()))

    if m <= len(ordered):
        return ordered[:m]

    plan = ordered[:]
    pool_size = min(len(ordered), max(3, (len(ordered) + 2) // 3))
    repeat_pool = ordered[:pool_size]
    while len(plan) < m:
        plan.append(random.choice(repeat_pool))
    return plan


def _kp_blob(kp: dict[str, Any] | None) -> str:
    if not kp:
        return ""
    return f"{kp.get('name_cn') or ''} {kp.get('name_en') or ''} {kp.get('name') or ''}"


def is_figure_coverage_kp(kp: dict[str, Any] | None) -> bool:
    blob = _kp_blob(kp)
    if not blob:
        return False
    # Do NOT match bare "竖式/规范" algorithm KPs — only the dedicated column ± KP.
    if re.search(r"1000以内的减法|subtraction within 1000", blob, re.I):
        return True
    if re.search(r"三位数加减", blob):
        return True
    if re.search(r"three-digit.*(add|sub)|3-digit add/sub|column.*(add|sub)", blob, re.I):
        return True
    if re.search(r"周长与面积|perimeter\s*&\s*area|perimeter and area", blob, re.I):
        return True
    return False


def should_force_figure_coverage(
    *,
    subject_code: str | None = None,
    grade_code: str | None = None,
    grade_level: Any = None,
    student_profile: dict[str, Any] | None = None,
) -> bool:
    profile = student_profile or {}
    subj = str(subject_code or profile.get("subject_code") or "").lower()
    if subj not in ("math", "mathematics"):
        return False
    code = str(grade_code or profile.get("grade_code") or "").upper()
    if code in ("G3", "G4", "3", "4"):
        return True
    try:
        lvl = int(grade_level if grade_level is not None else profile.get("grade_level"))
    except (TypeError, ValueError):
        return False
    return lvl in (3, 4)


def ensure_figure_coverage_in_plan(
    plan: list[int],
    knowledge_points: list[dict[str, Any]],
    *,
    enabled: bool = True,
) -> list[int]:
    """Guarantee ≥1 column-± or perimeter/area KP slot when those KPs exist (FS-20261119)."""
    out = [int(x) for x in (plan or []) if x is not None]
    if not enabled or not out:
        return out
    by_id = {
        int(kp["id"]): kp
        for kp in (knowledge_points or [])
        if kp and kp.get("id") is not None
    }
    if any(is_figure_coverage_kp(by_id.get(kid)) for kid in out):
        return out
    targets = [int(kp["id"]) for kp in by_id.values() if is_figure_coverage_kp(kp)]
    if not targets:
        return out
    out[-1] = random.choice(targets)
    return out


def plan_rationale(plan: list[int], knowledge_points: list[dict[str, Any]]) -> str:
    kp_names = {int(kp["id"]): kp.get("name_en") or kp.get("name_cn") or str(kp["id"]) for kp in knowledge_points}
    parts = [f"slot {i}: KP {kid} ({kp_names.get(kid, '?')})" for i, kid in enumerate(plan)]
    return "; ".join(parts)
