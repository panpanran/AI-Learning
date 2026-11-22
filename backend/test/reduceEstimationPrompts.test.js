'use strict';

const prompts = require('../lib/prompts');

describe('FS-20261121 estimation prompt ban', () => {
  it('includes English estimation ban in diagnostic system prompt', () => {
    expect(prompts.diagnostic.system_en).toMatch(/Estimation \/ mental-strategy ban/i);
    expect(prompts.diagnostic.system_en).toMatch(/exact answer/i);
  });

  it('includes Chinese estimation ban in diagnostic system prompt', () => {
    expect(prompts.diagnostic.system_zh).toMatch(/禁止估算题/);
    expect(prompts.diagnostic.system_zh).toMatch(/精确答案/);
  });
});
