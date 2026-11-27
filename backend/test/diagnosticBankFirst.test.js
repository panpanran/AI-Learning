'use strict';

const {
    planBankThenAgents,
    mergeBankAndAgentQuestions,
    runBankFirstThenAgents,
} = require('../lib/diagnosticBankFirst');

describe('planBankThenAgents (FS-20261122)', () => {
    it('AC-1: full bank skips agents', () => {
        const p = planBankThenAgents({ numQuestions: 5, bankCount: 5, agentsEnabled: true });
        expect(p.skipAgents).toBe(true);
        expect(p.askAgents).toBe(0);
        expect(p.takeFromBank).toBe(5);
        expect(p.source).toBe('question-bank');
    });

    it('AC-2: shortfall asks agents for missing only', () => {
        const p = planBankThenAgents({ numQuestions: 5, bankCount: 2, agentsEnabled: true });
        expect(p.skipAgents).toBe(false);
        expect(p.takeFromBank).toBe(2);
        expect(p.askAgents).toBe(3);
        expect(p.source).toBe('question-bank+agents');
    });

    it('AC-3: empty bank asks agents for full N', () => {
        const p = planBankThenAgents({ numQuestions: 5, bankCount: 0, agentsEnabled: true });
        expect(p.askAgents).toBe(5);
        expect(p.takeFromBank).toBe(0);
        expect(p.source).toBe('agents-service');
    });
});

describe('mergeBankAndAgentQuestions', () => {
    it('prefers bank order and dedupes by hash', () => {
        const bank = [
            { id: 1, content_options_hash: 'a' },
            { id: 2, content_options_hash: 'b' },
        ];
        const agents = [
            { id: 3, content_options_hash: 'b' },
            { id: 4, content_options_hash: 'c' },
            { id: 5, content_options_hash: 'd' },
        ];
        const out = mergeBankAndAgentQuestions(bank, agents, 4);
        expect(out.map((q) => q.id)).toEqual([1, 2, 4, 5]);
    });
});

describe('runBankFirstThenAgents', () => {
    it('AC-1: does not call agents when bank is full', async () => {
        const runAgents = vi.fn(async () => ({ questions: [{ id: 99 }] }));
        const result = await runBankFirstThenAgents({
            numQuestions: 2,
            agentsEnabled: true,
            fetchBankQuestions: async () => [
                { id: 1, content_options_hash: 'h1', knowledge_point_id: 10 },
                { id: 2, content_options_hash: 'h2', knowledge_point_id: 11 },
            ],
            runAgents,
        });
        expect(runAgents).not.toHaveBeenCalled();
        expect(result.agentsCalled).toBe(false);
        expect(result.source).toBe('question-bank');
        expect(result.questions).toHaveLength(2);
    });

    it('AC-2: calls agents with shortfall count and merges', async () => {
        const runAgents = vi.fn(async (n) => ({
            questions: Array.from({ length: n }, (_, i) => ({
                id: 100 + i,
                content_options_hash: `a${i}`,
                knowledge_point_id: 20,
            })),
            lesson: { images: [] },
            knowledge_point_ids_plan: Array.from({ length: n }, () => 20),
        }));
        const result = await runBankFirstThenAgents({
            numQuestions: 5,
            agentsEnabled: true,
            fetchBankQuestions: async () => [
                { id: 1, content_options_hash: 'h1', knowledge_point_id: 10 },
                { id: 2, content_options_hash: 'h2', knowledge_point_id: 11 },
            ],
            runAgents,
        });
        expect(runAgents).toHaveBeenCalledWith(3);
        expect(result.agentsCalled).toBe(true);
        expect(result.source).toBe('question-bank+agents');
        expect(result.questions).toHaveLength(5);
        expect(result.questions.slice(0, 2).map((q) => q.id)).toEqual([1, 2]);
    });

    it('AC-3: empty bank asks agents for N', async () => {
        const runAgents = vi.fn(async (n) => ({
            questions: Array.from({ length: n }, (_, i) => ({
                id: i + 1,
                content_options_hash: `x${i}`,
            })),
        }));
        const result = await runBankFirstThenAgents({
            numQuestions: 5,
            agentsEnabled: true,
            fetchBankQuestions: async () => [],
            runAgents,
        });
        expect(runAgents).toHaveBeenCalledWith(5);
        expect(result.source).toBe('agents-service');
        expect(result.questions).toHaveLength(5);
    });
});
