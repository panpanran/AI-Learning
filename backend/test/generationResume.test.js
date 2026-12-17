const {
    createGenerationProgress,
    updateGenerationProgress,
    claimGenerationRun,
    getGenerationProgress,
} = require('../lib/generationProgress');

describe('diagnostic generation survives a closed page', () => {
    it('keeps one run when the same progress id is claimed twice and stores the finished questions', () => {
        const created = createGenerationProgress({ userId: 4, kind: 'diagnostic' });
        const first = claimGenerationRun(created.id, 4);
        const second = claimGenerationRun(created.id, 4);
        expect(first.alreadyRunning).toBe(false);
        expect(second.alreadyRunning).toBe(true);
        expect(second.job.result).toBeNull();

        const questions = [{ id: 1, content_en: 'What is 1+1?' }];
        updateGenerationProgress(created.id, 4, {
            stage: 'completed',
            percent: 100,
            message: 'Questions are ready',
            result: { questions },
        });
        const saved = getGenerationProgress(created.id, 4);
        expect(saved.result.questions).toEqual(questions);
        const third = claimGenerationRun(created.id, 4);
        expect(third.job.result.questions).toEqual(questions);
    });

    it('starts a new run when the previous one already failed', () => {
        const created = createGenerationProgress({ userId: 4, kind: 'diagnostic' });
        claimGenerationRun(created.id, 4);
        updateGenerationProgress(created.id, 4, {
            stage: 'failed',
            percent: 100,
            message: 'Question generation failed',
            error: 'short set',
        });
        const again = claimGenerationRun(created.id, 4);
        expect(again.alreadyRunning).toBe(false);
        expect(again.job.stage).toBe('queued');
        expect(again.job.error).toBeNull();
        expect(again.job.result).toBeNull();
    });
});
