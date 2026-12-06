from app.agents.lint_collector import (
    active_lints_for_prompt,
    lint_from_feedback,
    merge_lints,
    seed_lints,
)


def test_comment_becomes_lint_even_when_dismissed():
    lint = lint_from_feedback(
        comment="除法题不要画竖式加号",
        category="not_a_bug",
        feedback_id=12,
        knowledge_point_id=2,
    )
    assert lint is not None
    assert "竖式" in lint["rule"]
    assert lint["source"] == "feedback"
    assert lint["source_id"] == "12"


def test_blank_comment_is_skipped():
    assert lint_from_feedback(comment="  ") is None
    assert lint_from_feedback(comment="ok") is None


def test_active_lints_include_seeds_without_database():
    rules = [row["rule"] for row in active_lints_for_prompt()]
    assert any("vertical_arith" in rule for rule in rules)
    assert any("Perimeter and area" in rule for rule in rules)
    assert len(seed_lints()) >= 4


def test_memory_traits_are_grouped_by_category():
    from app.skills.lint import skill_lints_by_category

    grouped = skill_lints_by_category()
    assert "math.stem" in grouped
    assert "math.figure" in grouped
    assert "math.coverage" in grouped
    assert any("mental strategy" in row["rule"] for row in grouped["math.stem"])


def test_merge_dedupes_case():
    merged = merge_lints(
        [{"rule": "Never draw a plus column on division"}],
        [{"rule": "never draw a plus column on division"}],
    )
    assert len(merged) == 1
