"""Skills an agent can run. Each skill is a folder with SKILL.md and code.

Agents stay one module per role under app/agents. A skill is a shared procedure,
not another agent and not a test.
"""

from app.skills.lint import SKILL_ID as LINT_SKILL_ID
from app.skills.lint import skill_lints, skill_lints_by_category

SKILLS = {
    LINT_SKILL_ID: {
        "id": LINT_SKILL_ID,
        "path": "app/skills/lint",
        "used_by": ["lint_collector", "generator"],
    },
}

__all__ = ["SKILLS", "skill_lints", "skill_lints_by_category"]
