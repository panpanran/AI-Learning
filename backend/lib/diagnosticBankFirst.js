'use strict';

/**
 * FS-20261122: plan how many bank vs agents items for diagnostic.
 * Prefer Neon unused (caller already filtered by weak/focus KPs); AI only for shortfall.
 */
function planBankThenAgents({ numQuestions, bankCount, agentsEnabled }) {
    const n = Math.max(1, Math.min(20, Number(numQuestions) || 1));
    const bank = Math.max(0, Number(bankCount) || 0);
    if (!agentsEnabled) {
        return {
            need: n,
            takeFromBank: Math.min(bank, n),
            askAgents: 0,
            skipAgents: true,
            source: bank >= n ? 'question-bank' : 'express',
        };
    }
    const takeFromBank = Math.min(bank, n);
    const askAgents = Math.max(0, n - takeFromBank);
    return {
        need: n,
        takeFromBank,
        askAgents,
        skipAgents: askAgents === 0,
        source: askAgents === 0
            ? 'question-bank'
            : (takeFromBank > 0 ? 'question-bank+agents' : 'agents-service'),
    };
}

function mergeBankAndAgentQuestions(bankQuestions, agentQuestions, need) {
    const n = Math.max(1, Math.min(20, Number(need) || 1));
    const bank = Array.isArray(bankQuestions) ? bankQuestions.filter(Boolean) : [];
    const agents = Array.isArray(agentQuestions) ? agentQuestions.filter(Boolean) : [];
    const seen = new Set();
    const out = [];
    const push = (q) => {
        if (!q || out.length >= n) return;
        const h = q.content_options_hash != null ? String(q.content_options_hash) : null;
        const key = h || `id:${q.id != null ? q.id : out.length}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(q);
    };
    for (const q of bank) push(q);
    for (const q of agents) push(q);
    return out;
}

/**
 * Orchestrate bank-first then agents shortfall.
 * @param {object} opts
 * @param {number} opts.numQuestions
 * @param {boolean} opts.agentsEnabled
 * @param {() => Promise<object[]>} opts.fetchBankQuestions
 * @param {(n: number) => Promise<{ questions?: object[], lesson?: object, knowledge_point_ids_plan?: number[] }|null>} opts.runAgents
 */
async function runBankFirstThenAgents({
    numQuestions,
    agentsEnabled,
    fetchBankQuestions,
    runAgents,
}) {
    const n = Math.max(1, Math.min(20, Number(numQuestions) || 1));
    let bankQuestions = [];
    if (typeof fetchBankQuestions === 'function') {
        try {
            const rows = await fetchBankQuestions();
            bankQuestions = Array.isArray(rows) ? rows.filter(Boolean) : [];
        } catch {
            bankQuestions = [];
        }
    }

    const plan = planBankThenAgents({
        numQuestions: n,
        bankCount: bankQuestions.length,
        agentsEnabled: Boolean(agentsEnabled),
    });
    const bankSlice = bankQuestions.slice(0, plan.takeFromBank);

    if (plan.skipAgents || typeof runAgents !== 'function') {
        return {
            questions: bankSlice.slice(0, n),
            lesson: null,
            knowledge_point_ids_plan: bankSlice.map((q) => q && q.knowledge_point_id).filter((id) => Number.isInteger(Number(id))).map(Number),
            source: plan.source,
            agentsCalled: false,
            askAgents: 0,
        };
    }

    const agentsResult = await runAgents(plan.askAgents);
    const agentQuestions = (agentsResult && Array.isArray(agentsResult.questions))
        ? agentsResult.questions
        : [];
    const merged = mergeBankAndAgentQuestions(bankSlice, agentQuestions, n);
    const planFromAgents = (agentsResult && Array.isArray(agentsResult.knowledge_point_ids_plan))
        ? agentsResult.knowledge_point_ids_plan
        : [];
    const kpPlan = [
        ...bankSlice.map((q) => (q && q.knowledge_point_id != null ? Number(q.knowledge_point_id) : null)),
        ...planFromAgents,
    ].filter((id) => Number.isInteger(id));

    return {
        questions: merged,
        lesson: (agentsResult && agentsResult.lesson) || null,
        knowledge_point_ids_plan: kpPlan.slice(0, n),
        source: plan.source,
        agentsCalled: true,
        askAgents: plan.askAgents,
    };
}

module.exports = {
    planBankThenAgents,
    mergeBankAndAgentQuestions,
    runBankFirstThenAgents,
};
