'use strict';

const prompts = require('../lib/prompts');

describe('FS-20261121 estimation prompt ban', () => {
  it('includes English estimation ban in diagnostic system prompt', () => {
    expect(prompts.diagnostic.system_en).toMatch(/NEVER ask for a mental strategy/i);
    expect(prompts.diagnostic.system_en).toMatch(/exact numeric result/i);
  });

  it('includes Chinese estimation ban in diagnostic system prompt', () => {
    expect(prompts.diagnostic.system_zh).toMatch(/禁止估算、四舍五入、心算策略/);
    expect(prompts.diagnostic.system_zh).toMatch(/精确得数/);
  });
});
