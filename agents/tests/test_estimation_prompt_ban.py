"""FS-20261121: diagnostic prompts forbid estimate/mental-strategy for non-estimation KPs."""

from app.prompts.diagnostic import SYSTEM_EN, SYSTEM_ZH


def test_system_en_has_estimation_ban():
    assert "NEVER ask for a mental strategy" in SYSTEM_EN
    assert "exact numeric result" in SYSTEM_EN


def test_system_zh_has_estimation_ban():
    assert "禁止估算、四舍五入、心算策略" in SYSTEM_ZH
    assert "精确得数" in SYSTEM_ZH
