"""FS-20261121: diagnostic prompts forbid estimate/mental-strategy for non-estimation KPs."""

from app.prompts.diagnostic import SYSTEM_EN, SYSTEM_ZH


def test_system_en_has_estimation_ban():
    assert "Estimation / mental-strategy ban" in SYSTEM_EN
    assert "exact answer" in SYSTEM_EN


def test_system_zh_has_estimation_ban():
    assert "禁止估算题" in SYSTEM_ZH
    assert "精确答案" in SYSTEM_ZH
