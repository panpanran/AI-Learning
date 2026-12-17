'use strict';

const { assessAndRepair, strategyValue } = require('../lib/questionIntegrity');

describe('question integrity', () => {
    it('adds a bar chart when the months and values are already in the question', () => {
        const report = assessAndRepair({
            content_en: 'Looking at the bar chart, which month has the highest value?',
            content_cn: '观察条形统计图，哪个月份的数值最高？',
            answer_en: 'July',
            answer_cn: 'July',
            options: { en: ['January', 'March', 'May', 'July'], zh: ['January', 'March', 'May', 'July'] },
            metadata: { nums: [10, 25, 40, 60], type: 'other' },
        }, { mode: 'feedback' });
        expect(report.repairs).toContain('chart');
        expect(report.blocking).toEqual([]);
        expect(report.question.metadata.chart).toMatchObject({
            type: 'bar',
            labels: ['January', 'March', 'May', 'July'],
            values: [10, 25, 40, 60],
        });
    });

    it('builds a rainfall chart from Jan-Apr instead of the unit options', () => {
        const report = assessAndRepair({
            content_en: 'Which unit is used on the y-axis of a bar chart showing monthly rainfall: 30, 50, 70, 60 (Jan-Apr)?',
            content_cn: '条形图显示1-4月降雨量30,50,70,60，y轴单位是什么？',
            answer_en: 'Millimeters',
            answer_cn: '毫米',
            options: { en: ['Millimeters', 'Liters', 'Kilograms', 'Degrees'], zh: ['毫米', '升', '千克', '度'] },
            metadata: { nums: [30, 50, 70, 60], type: 'other' },
        }, { mode: 'feedback' });
        expect(report.question.metadata.chart.labels).toEqual(['Jan', 'Feb', 'Mar', 'Apr']);
        expect(report.question.metadata.chart.values).toEqual([30, 50, 70, 60]);
        expect(report.question.metadata.chart.yLabel).toBe('mm');
    });

    it('does not invent a chart for a definition question', () => {
        const report = assessAndRepair({
            content_en: 'In a bar chart, what does the length of the bar represent?',
            content_cn: '在条形图中，条的长度表示什么？',
            answer_en: 'The value',
            answer_cn: '数值',
            options: { en: ['The value', 'The title', 'The color', 'The year'], zh: ['数值', '标题', '颜色', '年份'] },
            metadata: { type: 'other' },
        }, { mode: 'generate' });
        expect(report.blocking).toEqual([]);
        expect(report.question.metadata.chart).toBeUndefined();
    });

    it('stores 1000 as 10:00 on a clock question', () => {
        const report = assessAndRepair({
            content_en: 'If a bus leaves at 9:15 and the trip takes 45 minutes, what time does it arrive?',
            content_cn: '如果公交车9:15出发，行程需要45分钟，几点到达？',
            answer_en: '1000',
            answer_cn: '1000',
            explanation_en: '9:15 plus 45 minutes is 10:00 (1000 in 24-hour format without colon).',
            explanation_cn: '9:15加45分钟是10:00（24小时制写作1000）。',
            metadata: { nums: [915, 45], type: 'other' },
        }, { mode: 'feedback' });
        expect(report.repairs).toContain('clock');
        expect(report.question.answer_en).toBe('10:00');
        expect(report.question.explanation_en).not.toMatch(/\b1000\b/);
        expect(report.question.explanation_cn).not.toMatch(/1000/);
    });

    it('corrects 498 × 23 rounded to the nearest ten from 5000 to 10000', () => {
        const report = assessAndRepair({
            content_en: 'Estimate the product of 498 and 23 by rounding each number to the nearest ten and multiplying.',
            content_cn: '通过将498和23分别四舍五入到最接近的十位，然后相乘，估算乘积。',
            answer_en: '5000',
            answer_cn: '5000',
            explanation_en: 'Correct answer is 10,000.',
            explanation_cn: '正确答案是 10,000。',
            metadata: { nums: [498, 23], type: 'multiplication', context: 'estimation by rounding' },
        }, { mode: 'feedback' });
        expect(report.repairs).toContain('estimate_answer');
        expect(report.question.answer_en).toBe('10000');
        expect(report.blocking).toEqual([]);
    });

    it('picks the option closest to 490 × 60', () => {
        const report = assessAndRepair({
            content_en: 'Estimate the product of 487 and 63 by rounding each number to the nearest ten.',
            content_cn: '将487和63分别四舍五入到最接近的十，估算它们的乘积是多少？',
            answer_en: '31000',
            answer_cn: '31000',
            options: { en: ['30000', '28000', '31000', '27000'], zh: ['30000', '28000', '31000', '27000'] },
            metadata: { nums: [487, 63], type: 'other', context: 'estimating product' },
        }, { mode: 'feedback' });
        expect(report.question.answer_en).toBe('30000');
        expect(report.question.explanation_en).toMatch(/30000/);
    });

    it('does not treat 35 tens as 350 just because the explanation multiplies back', () => {
        const report = assessAndRepair({
            content_en: 'How many groups of 10 are there in 350?',
            content_cn: '350 里面一共有多少个十？',
            answer_en: '35',
            answer_cn: '35',
            explanation_en: '350 contains 35 tens because 35 times 10 equals 350.',
            explanation_cn: '350中有35个十，因为35乘10等于350。',
            metadata: { nums: [350], type: 'other' },
        }, { mode: 'feedback' });
        expect(report.question.answer_en).toBe('35');
        expect(report.repairs).toEqual([]);
        expect(report.blocking).toEqual([]);
    });

    it('flags equivalent fractions and an open numeric range', () => {
        const fractions = assessAndRepair({
            content_en: 'What is the probability of drawing a red card from a deck with 4 red cards and 6 black cards?',
            content_cn: '抽到红牌的概率是多少？',
            answer_en: '2/5',
            answer_cn: '2/5',
            options: { en: ['2/5', '4/10', '4/6', '6/10'], zh: ['2/5', '4/10', '4/6', '6/10'] },
            metadata: { nums: [4, 6], type: 'other' },
        }, { mode: 'feedback' });
        expect(fractions.blocking.map((b) => b.code)).toContain('equivalent_options');

        const between = assessAndRepair({
            content_en: 'Enter a number greater than 5,678 but less than 5,700.',
            content_cn: '哪个数比 5,678 大，但比 5,700 小？',
            answer_en: '5690',
            answer_cn: '5690',
            metadata: { nums: [5678, 5700], type: 'other' },
        }, { mode: 'feedback' });
        expect(between.blocking.map((b) => b.code)).toContain('open_range');

        const range = assessAndRepair({
            content_en: 'Find a three-digit number that rounds to 730 when rounded to the nearest ten. Write one such number.',
            content_cn: '找一个三位数，四舍五入到最近的十是 730。写出一个这样的数。',
            answer_en: '732',
            answer_cn: '732',
            metadata: { nums: [730], type: 'other' },
        }, { mode: 'generate' });
        expect(range.blocking.map((b) => b.code)).toContain('open_range');

        const rounded = assessAndRepair({
            content_en: 'Round 732 to the nearest ten.',
            content_cn: '732 四舍五入到最近的十是多少？',
            answer_en: '730',
            answer_cn: '730',
            metadata: { nums: [732], type: 'other' },
        }, { mode: 'generate' });
        expect(rounded.blocking.map((b) => b.code)).not.toContain('open_range');
    });

    it('switches 499 + 302 to the only strategy that equals 801', () => {
        const report = assessAndRepair({
            content_en: 'Choose the best mental strategy to solve 499 + 302 quickly.',
            content_cn: '选择解决 499 + 302 的最佳口算策略。',
            answer_en: 'Add 500 + 300 then subtract 1',
            answer_cn: '先算500 + 300再减1',
            options: {
                en: [
                    'Add 500 + 300 then subtract 1',
                    'Add 490 + 310',
                    'Add 400 + 200 then add 201',
                    'Add 499 + 300',
                ],
                zh: [
                    '先算500 + 300再减1',
                    '先算490 + 310',
                    '先算400 + 200再加201',
                    '先算499 + 300',
                ],
            },
            metadata: { nums: [499, 302], type: 'addition' },
        }, { mode: 'feedback' });
        expect(strategyValue('Add 500 + 300 then subtract 1')).toBe(799);
        expect(report.question.answer_en).toBe('Add 400 + 200 then add 201');
        expect(report.question.answer_cn).toBe('先算400 + 200再加201');
    });

    it('blocks a strategy item when every option is the same sum', () => {
        const report = assessAndRepair({
            content_en: 'What is a good mental strategy to calculate 368 + 457 quickly?',
            content_cn: '计算368加457时，哪种口算策略更好？',
            answer_en: 'Add 368 + 400 then add 57',
            answer_cn: '先算368加400再加57',
            options: {
                en: [
                    'Add 368 + 400 then add 57',
                    'Add 368 + 50 then add 407',
                    'Add 368 + 500 then subtract 43',
                    'Add 368 + 60 then add 397',
                ],
                zh: ['a', 'b', 'c', 'd'],
            },
            metadata: { nums: [368, 457], type: 'addition' },
        }, { mode: 'feedback' });
        expect(report.blocking.map((b) => b.code)).toContain('equivalent_strategies');
        expect(report.repairs).not.toContain('strategy_answer');
    });

    it('keeps rounding to the nearest ten and still drops a bare estimate', () => {
        const rounded = assessAndRepair({
            content_en: 'Estimate the product of 298 and 43 by rounding to the nearest ten.',
            content_cn: '把 298 和 43 四舍五入到最近的十，再求积。',
            answer_en: '12000',
            answer_cn: '12000',
            options: { en: ['12000', '13000', '11000', '14000'], zh: ['12000', '13000', '11000', '14000'] },
            metadata: { nums: [298, 43], type: 'multiplication' },
        }, { mode: 'generate' });
        expect(rounded.blocking.map((b) => b.code)).not.toContain('forbidden_estimate');
        const bare = assessAndRepair({
            content_en: 'Estimate 29 + 31.',
            content_cn: '估算 29 + 31。',
            answer_en: '60',
            answer_cn: '60',
            options: { en: ['60', '50', '70', '40'], zh: ['60', '50', '70', '40'] },
            metadata: { nums: [29, 31], type: 'addition' },
        }, { mode: 'generate' });
        expect(bare.blocking.map((b) => b.code)).toContain('forbidden_estimate');
    });

    it('keeps an ordinary exact sum', () => {
        const q = {
            content_en: 'What is 45 + 15?',
            content_cn: '45 + 15 等于多少？',
            answer_en: '60',
            answer_cn: '60',
            explanation_en: '45 + 15 = 60.',
            explanation_cn: '45 + 15 = 60。',
            options: { en: ['60', '50', '70', '30'], zh: ['60', '50', '70', '30'] },
            metadata: { nums: [45, 15], type: 'addition' },
        };
        const report = assessAndRepair(q, { mode: 'generate' });
        expect(report.blocking).toEqual([]);
        expect(report.repairs).toEqual([]);
        expect(q.answer_en).toBe('60');
    });
});
