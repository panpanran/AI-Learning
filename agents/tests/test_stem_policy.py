"""Estimate and rounding stems are dropped. Comparison and rotation stay."""

from app.workers.stem_policy import drop_mental_strategy_questions, is_estimate_or_rounding_question


def test_drops_estimate_and_keeps_comparison_and_rotation():
    assert is_estimate_or_rounding_question({
        "content_en": "Estimate the sum of 498 and 305 by rounding each number to the nearest hundred.",
    })
    assert is_estimate_or_rounding_question({
        "content_cn": "把 498 和 305 四舍五入到百位再估算。",
    })
    assert is_estimate_or_rounding_question({
        "content_en": "What is 498 + 305?",
        "metadata": {"context": "estimation"},
    })
    kept = drop_mental_strategy_questions([
        {"content_en": "Estimate 498 - 305 by rounding numbers."},
        {"content_en": "Which number is the greatest: 3,456 or 3,465?"},
        {"content_en": "A shape is rotated 180 degrees around a point."},
    ])
    assert len(kept) == 2
    assert "greatest" in kept[0]["content_en"]
