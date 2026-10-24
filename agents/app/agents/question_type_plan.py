from __future__ import annotations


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
