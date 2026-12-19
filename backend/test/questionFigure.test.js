'use strict';

const {
    ensureQuestionFigure,
    parseFigure,
    questionMissingRequiredVisual,
} = require('../lib/questionFigure');
const {
    ensureFigureCoverageInPlan,
    ensureVerticalAndAreaInPlan,
    isFigureCoverageKp,
    shouldForceFigureCoverage,
} = require('../lib/knowledgePointPlanner');

describe('questionFigure', () => {
    it('synthesizes vertical_arith for addition without figure (AC-2)', () => {
        const q = {
            knowledge_point_id: 4312,
            metadata: { type: 'addition', nums: [256, 178] },
        };
        ensureQuestionFigure(q, {
            kpRow: { id: 4312, name_cn: '三位数加减（竖式）', name_en: 'Three-digit add/sub (column)' },
        });
        expect(q.metadata.figure.kind).toBe('vertical_arith');
        expect(q.metadata.figure.top).toBe(256);
        expect(q.metadata.figure.bottom).toBe(178);
        expect(q.metadata.figure.op).toBe('+');
    });

    it('synthesizes rectangle for perimeter/area KP (AC-3)', () => {
        const q = {
            knowledge_point_id: 99,
            metadata: { type: 'geometry', nums: [8, 5], unit: 'cm' },
        };
        ensureQuestionFigure(q, {
            kpRow: { id: 99, name_cn: '周长与面积：基础', name_en: 'Perimeter & area: basics' },
        });
        expect(q.metadata.figure.kind).toBe('rectangle');
        expect(q.metadata.figure.length).toBe(8);
        expect(q.metadata.figure.width).toBe(5);
    });

    it('preserves an existing valid figure (AC-4)', () => {
        const fig = { kind: 'triangle', base: 6, height: 4, unit: 'cm' };
        const q = { metadata: { type: 'geometry', nums: [6, 4], figure: fig } };
        ensureQuestionFigure(q, {
            kpRow: { name_cn: '周长与面积：基础', name_en: 'Perimeter & area' },
        });
        expect(q.metadata.figure.kind).toBe('triangle');
        expect(q.metadata.figure.base).toBe(6);
    });

    it('parseFigure rejects incomplete vertical', () => {
        expect(parseFigure({ kind: 'vertical_arith', top: 1, op: '+' })).toBeNull();
    });

    it('drops a plus column on division and on non-3-digit addition', () => {
        const division = {
            metadata: {
                type: 'division',
                nums: [8, 2],
                figure: { kind: 'vertical_arith', top: 8, bottom: 2, op: '+' },
            },
        };
        ensureQuestionFigure(division, { kpRow: { name_cn: '除法', name_en: 'Division' } });
        expect(division.metadata.figure).toBeUndefined();

        const shortAdd = { metadata: { type: 'addition', nums: [8, 2] } };
        ensureQuestionFigure(shortAdd, { kpRow: { name_cn: '三位数加减（竖式）', name_en: 'column' } });
        expect(shortAdd.metadata.figure).toBeUndefined();
    });

    it('uses minus for 3-digit subtraction', () => {
        const q = { metadata: { type: 'subtraction', nums: [402, 178] } };
        ensureQuestionFigure(q, { kpRow: { name_cn: '三位数加减（竖式）', name_en: 'column' } });
        expect(q.metadata.figure.op).toBe('-');
    });

    it('draws a minus column for subtraction within 1000, including 1000', () => {
        const q = { metadata: { type: 'subtraction', nums: [1000, 175] } };
        ensureQuestionFigure(q, { kpRow: { name_cn: '1000以内的减法', name_en: 'Subtraction within 1000' } });
        expect(q.metadata.figure).toMatchObject({ kind: 'vertical_arith', op: '-', top: 1000, bottom: 175 });
    });

    it('does not turn an addition item on the subtraction point into a minus column', () => {
        const q = { metadata: { type: 'addition', nums: [240, 160] } };
        ensureQuestionFigure(q, { kpRow: { name_cn: '1000以内的减法', name_en: 'Subtraction within 1000' } });
        expect(q.metadata.figure).toBeUndefined();
    });

    it('draws two shapes when the stem asks the student to look and gives no sizes', () => {
        const q = {
            content_en: 'Looking at two shapes, which one covers more space?',
            content_cn: '观察两个形状，哪一个覆盖的空间更大？',
            answer_en: 'Shape A',
            answer_cn: '形状 A',
            options: { en: ['Shape A', 'Shape B', 'They are the same size', 'Cannot determine'] },
            metadata: { form: 'plain', nums: [], type: 'geometry', context: 'visual comparison' },
        };
        ensureQuestionFigure(q, { kpRow: { name_en: '2.12 What Do We Need to Know?' } });
        expect(q.metadata.figure.kind).toBe('shape_pair');
        expect(q.metadata.figure.a.width * q.metadata.figure.a.height)
            .toBeGreaterThan(q.metadata.figure.b.width * q.metadata.figure.b.height);
        expect(questionMissingRequiredVisual(q)).toBe(false);
    });

    it('makes Shape B larger when that is the keyed answer', () => {
        const q = {
            content_en: 'Look at two shapes, which one covers more space?',
            answer_en: 'Shape B',
            metadata: { type: 'geometry' },
        };
        ensureQuestionFigure(q);
        expect(q.metadata.figure.b.width * q.metadata.figure.b.height)
            .toBeGreaterThan(q.metadata.figure.a.width * q.metadata.figure.a.height);
    });

    it('does not invent a picture when the stem already states the square counts', () => {
        const q = {
            content_en: 'Shape A is made of 14 unit squares, and Shape B is made of 18 unit squares. Which shape covers more space?',
            answer_en: 'Shape B',
            metadata: { type: 'geometry' },
        };
        ensureQuestionFigure(q);
        expect(q.metadata.figure).toBeUndefined();
    });

    it('flags a look-at-shapes question that still has no figure', () => {
        const q = {
            content_en: 'Looking at two shapes, which one covers more space?',
            answer_en: 'Cannot determine',
            options: { en: ['Shape A', 'Shape B', 'They are the same size', 'Cannot determine'] },
            metadata: { type: 'geometry' },
        };
        ensureQuestionFigure(q);
        expect(questionMissingRequiredVisual(q)).toBe(true);
    });
});

describe('ensureFigureCoverageInPlan', () => {
    const kps = [
        { id: 1, name_cn: '乘法', name_en: 'Multiplication' },
        { id: 2, name_cn: '除法', name_en: 'Division' },
        { id: 3, name_cn: '分数', name_en: 'Fractions' },
        { id: 4312, name_cn: '三位数加减（竖式）', name_en: 'Three-digit add/sub (column)' },
        { id: 99, name_cn: '周长与面积：基础', name_en: 'Perimeter & area: basics' },
    ];

    it('injects a coverage KP when plan misses both (AC-1)', () => {
        const plan = ensureFigureCoverageInPlan([1, 2, 3, 1, 2], kps, { enabled: true });
        expect(plan).toHaveLength(5);
        const covered = plan.some((id) => isFigureCoverageKp(kps.find((k) => k.id === id)));
        expect(covered).toBe(true);
        expect([4312, 99]).toContain(plan[plan.length - 1]);
    });

    it('leaves plan unchanged when already covered', () => {
        const plan = ensureFigureCoverageInPlan([1, 4312, 3, 2, 1], kps, { enabled: true });
        expect(plan).toEqual([1, 4312, 3, 2, 1]);
    });

    it('no-ops when disabled', () => {
        const plan = ensureFigureCoverageInPlan([1, 2, 3, 1, 2], kps, { enabled: false });
        expect(plan).toEqual([1, 2, 3, 1, 2]);
    });

    it('does not treat bare 竖式/规范 algorithm KPs as figure coverage', () => {
        expect(isFigureCoverageKp({ name_cn: '加减算理与算法：竖式/规范', name_en: 'algorithms' })).toBe(false);
        expect(isFigureCoverageKp({ name_cn: '三位数加减（竖式）', name_en: '3-digit add/sub (column)' })).toBe(true);
        const plan = ensureFigureCoverageInPlan(
            [1, 2, 3, 1, 2],
            [...kps, { id: 761, name_cn: '加减算理与算法：竖式/规范', name_en: 'algorithms' }],
            { enabled: true }
        );
        expect([4312, 99]).toContain(plan[plan.length - 1]);
    });

    it('reserves both a column slot and an area slot', () => {
        const plan = ensureVerticalAndAreaInPlan([1, 2, 3, 1, 2], kps, { enabled: true });
        expect(plan).toContain(4312);
        expect(plan).toContain(99);
    });

    it('reserves the subtraction-within-1000 point for the column when it exists', () => {
        const withSub = [
            ...kps,
            { id: 4315, name_cn: '1000以内的减法', name_en: 'Subtraction within 1000' },
        ];
        const plan = ensureVerticalAndAreaInPlan([1, 2, 3, 1, 2], withSub, { enabled: true });
        expect(plan).toContain(4315);
        expect(plan).toContain(99);
        expect(plan).not.toContain(4312);
    });

    it('shouldForceFigureCoverage only for math G3/G4', () => {
        expect(shouldForceFigureCoverage({ subjectCode: 'math', gradeCode: 'G3' })).toBe(true);
        expect(shouldForceFigureCoverage({ subjectCode: 'math', gradeLevel: 4 })).toBe(true);
        expect(shouldForceFigureCoverage({ subjectCode: 'math', gradeCode: 'G5' })).toBe(false);
        expect(shouldForceFigureCoverage({ subjectCode: 'english', gradeCode: 'G3' })).toBe(false);
    });
});
