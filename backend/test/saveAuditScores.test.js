const { auditLogMeta } = require('../lib/ragasAuditor');
const { requestLangWatchResponseRelevancy } = require('../lib/langwatchReporter');

describe('save diagnostic scores', () => {
    it('audit record omits the database pool so the score log can be written', () => {
        const timer = setTimeout(() => {}, 60000);
        const meta = auditLogMeta({
            userId: 7,
            gradeId: 3,
            subjectId: 1,
            pool: { idleTimer: timer },
        });

        expect(meta.userId).toBe(7);
        expect(meta.gradeId).toBe(3);
        expect(meta.pool).toBeUndefined();
        expect(JSON.stringify({ meta })).toContain('"userId":7');
        clearTimeout(timer);
    });

    it('does not call the LangWatch evaluation API', async () => {
        const originalFetch = global.fetch;
        global.fetch = async () => {
            throw new Error('LangWatch evaluation API should not be called');
        };
        try {
            const score = await requestLangWatchResponseRelevancy({
                question: 'What is 2+2?',
                answer: '4',
            });
            expect(score).toBeNull();
        } finally {
            if (originalFetch === undefined) delete global.fetch;
            else global.fetch = originalFetch;
        }
    });
});
