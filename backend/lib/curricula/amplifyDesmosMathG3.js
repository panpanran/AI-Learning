'use strict';

/**
 * Amplify Desmos Math, national Grade 3 sequence used by MCPS.
 * One lesson is one knowledge point. 7 units, 120 lessons.
 * Skill lines tell the question generator what that lesson assesses.
 */
const UNITS = [
    {
        unitNo: 1,
        unit_en: 'Unit 1: Introducing Multiplication',
        unit_zh: '单元1：认识乘法',
        lessons: [
            ['Finding Equal Groups', '找相等的组', 'Find equal groups in a familiar scene and say how many groups and how many in each group. Do not ask for a product yet.'],
            ['Equal Groups', '相等的组', 'Find the total in an equal-groups situation by counting or skip-counting. Groups of 2, 5, or 10. One exact total.'],
            ['More Equal Groups', '更多相等的组', 'Write a multiplication expression for an equal-groups drawing or story. Factors are whole numbers within 10.'],
            ['Book Clubs', '读书会', 'Solve an equal-groups multiplication story and represent it with a strip diagram. One exact product within 100.'],
            ['Choosing Your Own Strategy', '自己选策略', 'Solve a multiplication story with factors of 2, 5, or 10 and write the equation. One exact product.'],
            ["What's Missing?", '缺了什么', 'Write a multiplication equation with one unknown factor or product. The unknown is a whole number within 10.'],
            ['As a Matter of Fact', '2、5、10 的乘法', 'Practice multiplication facts with a factor of 2, 5, or 10. Ask for the product. No estimation.'],
            ['Searching for Arrays', '寻找阵列', 'Read an array as rows and columns and write a multiplication expression. Factors within 10.'],
            ['Arrays of Flavor', '阵列的两种读法', 'Write both multiplication sentences for one array, such as 3×4 and 4×3. Same product.'],
            ['Organizing Art Supplies', '整理美术用品', 'Solve an array word problem. Give the rows, columns, and one exact total.'],
            ['A Community Reading Event', '社区阅读活动', 'Solve a multiplication word problem with factors of 2, 3, 4, 5, or 10. One exact product within 100.'],
            ['Library Surveys', '图书馆调查', 'Read a picture graph or bar graph whose scale is 1. Ask how many are in one category. Include metadata.chart.'],
            ['School Surveys', '学校调查', 'Read a scaled picture graph. The scale is 2, 5, or 10. Ask for one category total. Include metadata.chart.'],
            ['Which Character Are You?', '你是哪个角色', 'Create or read a scaled picture graph. Ask a comparison that uses the scale. Include metadata.chart.'],
            ['Puppy Pile', '小狗堆', 'Read a scaled bar graph and compare two categories using the scale. Include metadata.chart with four categories.'],
            ['2, 5, or 10?', '2、5 还是 10', 'Choose or use a scale of 2, 5, or 10 to read a bar graph. One exact answer. Include metadata.chart.'],
            ['Raising the Bar', '画条形图', 'Build a scaled bar graph from a table of counts. Ask for one category or a comparison. Include metadata.chart.'],
            ['Favorite Season', '最喜欢的季节', 'Use a scaled bar graph to solve a one-step question. Include metadata.chart. One exact number.'],
        ],
    },
    {
        unitNo: 2,
        unit_en: 'Unit 2: Area and Multiplication',
        unit_zh: '单元2：面积与乘法',
        lessons: [
            ['Comparing Rugs', '比较地毯', 'Compare which flat figure covers more space by looking, without a formula. No numeric area yet.'],
            ['Which Covers More Space?', '哪一块盖住的更多', 'Compare two figures made of the same squares and say which has more squares.'],
            ['Tiling Figures', '用方块铺满', 'Tile a rectangle with unit squares and count them to find the area. Area is the number of squares.'],
            ['Area Hunt', '找面积', 'Count unit squares to find the area of a figure. The answer is a number of square units.'],
            ['Rectangles and Arrays', '长方形和阵列', 'See a tiled rectangle as an array of rows and columns. Relate the side lengths to the square count.'],
            ['Rectangular Rugs', '长方形地毯', 'Multiply length by width to find the area of a rectangle tiled with unit squares. One exact area.'],
            ['Toying With Tiles', '摆方块', 'Find the area of a rectangle made of unit squares by multiplying. Sides are whole numbers within 10.'],
            ['Using a Ruler', '用尺子量边长', 'Measure or use given side lengths in centimeters or inches, then multiply to find the area of a rectangle.'],
            ['Painting and Planting With Cheri', '粉刷和种植', 'Find a missing side of a rectangle when the area and the other side are known. One exact whole-number side.'],
            ['A Missing Puzzle Piece', '缺掉的一块', 'Find the area of a rectilinear figure by splitting it into two rectangles and adding the areas.'],
            ["Painting Cheri's House", '粉刷房子', 'Find the area of a figure made of two rectangles by adding the areas. One exact total.'],
            ['What Do We Need to Know?', '还要知道什么', 'Find the area of a composite rectangle when one side length must be found first. One exact area.'],
            ['Designing a Putting Green', '设计果岭', 'Find the area of a region between two rectangles, or a composite shape, by adding or subtracting areas.'],
        ],
    },
    {
        unitNo: 3,
        unit_en: 'Unit 3: Wrapping Up Addition and Subtraction Within 1,000',
        unit_zh: '单元3：千以内的加减',
        lessons: [
            ['Creating a Photo Gallery', '做相册', 'Show a three-digit number with hundreds, tens, and ones in more than one way. Place value within 1,000.'],
            ['Panda Patterns', '熊猫的规律', 'Use a known sum within 1,000 and a place-value pattern to find a nearby sum. One exact sum.'],
            ['How Would You Solve It?', '你怎么算', 'Add two three-digit numbers with a model or by breaking apart a number. One exact sum within 1,000.'],
            ['Adding Your Way', '用自己的方法加', 'Add within 1,000 using expanded form or partial sums. Show hundreds, tens, and ones. One exact sum.'],
            ['What Is an Algorithm?', '什么是算法', 'Add two numbers within 1,000 with a place-value algorithm. One exact sum. No estimation.'],
            ['Using Fewer Digits', '少写几位', 'Add within 1,000 and record the sum with a compact method. One exact sum.'],
            ['Determining Sums of 2 or More Addends', '两个以上的加数', 'Add three numbers within 1,000. One exact sum.'],
            ['Adding Strategically', '有策略地加', 'Choose a place-value strategy to add within 1,000. The answer is the exact sum, not an estimate.'],
            ['Subtracting Your Way', '用自己的方法减', 'Subtract within 1,000 using a model or a number line. One exact difference.'],
            ['Subtracting With an Algorithm', '用算法减', 'Subtract within 1,000 with expanded form. Decompose a ten or a hundred when needed. One exact difference.'],
            ['A New Algorithm', '另一种减法算法', 'Subtract a three-digit number with a written method. One exact difference within 1,000.'],
            ['Dynamic Decompositions', '拆开再减', 'Subtract within 1,000 by decomposing a hundred or a ten in more than one way. One exact difference.'],
            ['Subtracting From Zero?', '从 0 里减', 'Subtract across zeros within 1,000, such as 400 − 163. One exact difference.'],
            ['Subtracting Strategically', '有策略地减', 'Choose a place-value strategy to subtract within 1,000. The answer is the exact difference.'],
            ['Nearest on a Number Line', '数线上的最近', 'Round a three-digit number to the nearest ten or nearest hundred using a number line. The place is named in the question.'],
            ['Close Catch', '靠近哪个数', 'Round whole numbers within 1,000 to the nearest ten or hundred. Name the place. One exact rounded number.'],
            ["What's the Goal?", '凑到哪一位', 'Round numbers in a short table to the nearest ten or hundred. The place is the same for every number.'],
            ['Mystery Numbers', '神秘的数', 'Find a number within 1,000 that rounds to a given ten or hundred. Ask for one number that works, and say that any number in the range is not the task: ask for the number described.'],
            ['Does It Make Sense?', '这样合理吗', 'Use rounding to the nearest ten or hundred to tell which sum or difference is closest. The question names the place.'],
            ['Rep-re-sent!', '用图表示', 'Represent a two-step story with a strip diagram. The operations are addition, subtraction, or one multiplication. Then give one exact answer.'],
            ['Representing Information', '把信息写成式子', 'Write one equation for a two-step story within 1,000. Use a symbol for the unknown. Then solve it.'],
            ['Through the Lens of Numbers', '用数来看', 'Solve a two-step addition and subtraction story within 1,000. One exact answer.'],
        ],
    },
    {
        unitNo: 4,
        unit_en: 'Unit 4: Relating Multiplication to Division',
        unit_zh: '单元4：乘法与除法',
        lessons: [
            ['Packing Up Peppers', '装辣椒', 'Decide how a total can be split into equal groups. Introduce division. No remainder in the answer.'],
            ['Representing Division', '表示除法', 'Solve a how-many-in-each-group or how-many-groups division story with a drawing. Exact whole-number quotient within 100.'],
            ['Family Dinner', '家庭晚餐', 'Write a division sentence for an equal-groups situation and find the quotient. No remainder.'],
            ['Representing and Solving', '表示并求解', 'Use a strip diagram to solve a division story. Exact quotient. Divisor and quotient are whole numbers within 10.'],
            ["It's Chili in Here!", '这里好辣', 'Write both a multiplication equation and a division equation for the same equal-groups situation.'],
            ['Division and Multiplication Equations', '乘除算式', 'Solve a word problem that can be multiplication or division. One exact whole-number answer.'],
            ['Relating Quotients to Familiar Products', '用熟悉的积求商', 'Use a known multiplication fact to find a quotient. Facts within 10×10. One exact quotient.'],
            ['Patterns in Multiplication', '乘法里的规律', 'Find a pattern in a multiplication table, including even and odd products. Ask for the next number or the missing factor.'],
            ['Composing Rectangles', '拼长方形', 'Use the distributive property to break a rectangle into two smaller rectangles and find the area. One exact product.'],
            ['How Do You Split It?', '怎么拆', 'Multiply a one-digit number by breaking the other factor apart. Use the distributive property. One exact product.'],
            ['Groups of Groups of 10', '几个十', 'Multiply a one-digit number by a multiple of 10, such as 4×30. Use place value. One exact product.'],
            ['Multiplying Teen Numbers', '乘十几', 'Multiply a one-digit number by a teen number, such as 6×14, by breaking the teen apart. One exact product.'],
            ['Problems Around the Farm', '农场里的问题', 'Solve a one-step multiplication story with a one-digit factor and a teen or a multiple of 10. One exact product.'],
            ['Multiplying Numbers Greater Than 20', '乘比 20 大的数', 'Multiply a one-digit number by a two-digit number without regrouping, using place value. One exact product.'],
            ['Planting Pepper Seeds', '种辣椒籽', 'Solve a two-step story that uses addition or subtraction together with one multiplication or division. One exact answer.'],
            ['Setting Up the Birthday Party', '布置生日聚会', 'Divide a two-digit number by a one-digit number in a story where the quotient is a teen. Exact quotient, no remainder left over.'],
            ['Looking at the Numbers', '先看这些数', 'Divide a two-digit number by a one-digit number by thinking about place value. Exact quotient. No remainder in the answer.'],
            ['Lots and Lots of Groups', '很多组', 'Divide a two-digit number by a one-digit number using an area model or equal groups. Exact quotient.'],
            ['Be Flexible!', '换一种拆法', 'Divide a two-digit number by a one-digit number with partial quotients. Exact quotient. No remainder.'],
            ['Peppers and Apples, Oh My!', '辣椒和苹果', 'Solve a two-step story that mixes multiplication and division or addition. One exact answer. Do not ask for both a quotient and a remainder.'],
        ],
    },
    {
        unitNo: 5,
        unit_en: 'Unit 5: Fractions as Numbers',
        unit_zh: '单元5：分数是数',
        lessons: [
            ['Making Parts and Wholes', '分成几份', 'Tell whether a shape is split into equal parts. Halves, thirds, fourths, sixths, or eighths. Do not name a fraction yet if the parts are unequal.'],
            ['What Is a Fraction?', '什么是分数', 'Split a shape into halves, thirds, fourths, sixths, or eighths and name one equal part as a unit fraction.'],
            ['One Part Wonder', '其中的一份', 'Match a unit fraction to a picture, or solve a short unit-fraction story. Denominators 2, 3, 4, 6, or 8.'],
            ['More Parts, More Wholes', '更多的份', 'Name a non-unit fraction from an area model, such as 3/4. Denominators 2, 3, 4, 6, or 8.'],
            ['What Parts? How Many Parts?', '几份里的几份', 'Read a fraction from a fraction bar and say the numerator and denominator. One exact fraction.'],
            ['To the Number Line', '到数线上', 'Locate a unit fraction on a number line from 0 to 1. Denominators 2, 3, 4, 6, or 8.'],
            ['Fractions on the Number Line', '数线上的分数', 'Locate a fraction less than 1, or a fraction greater than 1, on a number line. One exact point.'],
            ['Cat Crossing', '小猫过河', 'Place a fraction on a number line that is partitioned into equal lengths. The answer is the fraction at a marked point.'],
            ['Location, Location, Location', '它在哪个位置', 'Find a fraction equal to 1, or name the fraction at a point, on a number line.'],
            ["Obita's Quilts", '奥比塔的被子', 'Find an equivalent fraction with fraction strips. Denominators 2, 3, 4, 6, or 8. One exact equivalent fraction.'],
            ['Generating Equivalent Fractions', '写出相等的分数', 'Generate an equivalent fraction from an area model. One exact fraction. Do not offer two equivalent fractions as different choices.'],
            ['Line-Up', '在数线上对齐', 'Show two equivalent fractions on number lines with different partitions. Ask which fraction matches a point.'],
            ['Whole Numbers and Fractions', '整数和分数', 'Recognize a fraction equal to a whole number, such as 4/4 = 1 or 6/3 = 2. One exact whole number or fraction.'],
            ['A New Denominator', '换一个分母', 'Use a same-size whole to compare or rewrite fractions that start with different denominators. Stay with denominators 2, 3, 4, 6, or 8.'],
            ['Seams About Right', '缝得对不对', 'Compare two unit fractions with different denominators, using a number line or the size of the parts. Say which is greater.'],
            ['Same Number of Parts', '份数相同', 'Compare fractions with the same numerator and different denominators. Say which is greater and why the parts are larger or smaller.'],
            ['Ruby the Red Panda', '小熊猫鲁比', 'Compare fractions with the same denominator. Say which is greater. One comparison, not a sum.'],
        ],
    },
    {
        unitNo: 6,
        unit_en: 'Unit 6: Measuring Length, Time, Liquid Volume, and Weight',
        unit_zh: '单元6：长度、时间、容积和重量',
        lessons: [
            ['Egg-cellent Pick', '挑鸡蛋', 'Measure a pictured length to the nearest half inch or quarter inch. The question names the unit.'],
            ['How Long Is It?', '它有多长', 'Measure an object to the nearest half inch. One exact measurement.'],
            ['More Precise Measurements', '量得更细', 'Measure to the nearest quarter inch. One exact measurement such as 2 1/4 or 3/4.'],
            ['Same Lengths, Different Names', '同样长，不同说法', 'Show that the same length can be named in more than one way, such as 2/4 inch and 1/2 inch. One exact pair or name.'],
            ['The Plot Chickens', '小鸡折线图', 'Read a line plot marked in halves or quarters of an inch. Ask how many measurements fall on one mark.'],
            ["Let's Make a Line Plot", '做一张折线图', 'Make or read a line plot of lengths in halves or quarters. Ask one question about the data. Include the plot values in metadata.'],
            ['Estimating Weight', '估计重量', 'Choose whether grams or kilograms are the right unit for an object. Do not ask for a numeric estimate of an unmeasured weight.'],
            ['Weight It Out', '称一称', 'Read a metric scale in grams or kilograms. One exact reading shown on the scale.'],
            ['Measuring Liquids', '量液体', 'Read or compare liquid volume in liters. One exact number of liters.'],
            ['How Much Liquid Does It Hold?', '能装多少', 'Find how many liters a container holds from a pictured measure. One exact whole-number volume in liters.'],
            ['Hands of Time', '钟面上的针', 'Read an analog clock to the minute and write the time. The answer is a clock time such as 10:00, not a plain integer.'],
            ['Chicken Time', '小鸡的时间', 'Find the end time or the start time when the elapsed time is given in minutes. Answer with a clock time.'],
            ['The Time in Between', '中间过了多久', 'Find the elapsed time between two clock times, in minutes. One exact number of minutes.'],
            ['All Kinds of Time', '各种时间问题', 'Solve a one-step time word problem about start, end, or elapsed time. One exact answer.'],
            ['Fair Questions', '容积问题', 'Solve a one-step liquid-volume word problem in liters. Add or subtract liters. One exact number of liters.'],
            ['Now Weight', '现在的重量', 'Solve a one-step mass word problem in grams or kilograms. One exact mass. Do not mix the units in the answer.'],
            ['For Good Measure', '量一量再算', 'Solve a one-step measurement word problem about length, time, volume, or mass. One exact answer with the unit named in the stem.'],
        ],
    },
    {
        unitNo: 7,
        unit_en: 'Unit 7: Two-Dimensional Shapes and Perimeter',
        unit_zh: '单元7：平面图形和周长',
        lessons: [
            ['Sorting Shapes', '给图形分类', 'Sort shapes by a shared attribute such as the number of sides or square corners. Ask which group a shape belongs to.'],
            ["Piho's Shapes", '皮霍的图形', 'Describe a quadrilateral by its sides and angles. Ask which attribute is true.'],
            ['Rectangles, Squares, and Rhombuses', '长方形、正方形和菱形', 'Identify rectangles, squares, and rhombuses from their attributes. One exact shape name or choice.'],
            ['More Quadrilaterals', '更多四边形', 'Draw or choose a quadrilateral that matches a description of sides and angles.'],
            ['Wax Prints', '蜡染图案', 'Draw or identify squares, rectangles, and rhombuses. Ask for the shape that matches all of the given attributes.'],
            ['Distance Around Shapes', '绕一圈的距离', 'Find the perimeter of a polygon drawn on a grid by counting unit lengths. One exact perimeter.'],
            ['Perimeters of Different Shapes', '不同图形的周长', 'Find the perimeter of a rectilinear shape from all of its side lengths. One exact perimeter.'],
            ['Fencing the Field', '给田地围栏', 'Find the perimeter of a polygon, or the missing side when the perimeter and the other sides are known. One exact length.'],
            ['Solving Perimeter Problems', '周长应用题', 'Solve a perimeter word problem. One exact length. Do not also ask for the area in the same question.'],
            ['In the Real World', '生活中的周长和面积', 'Solve a word problem that asks for either the perimeter or the area of a rectangle, and the question says which one. One exact answer.'],
            ['Perimeters and Areas', '周长和面积', 'Use the relationship between a rectangle’s perimeter and area. The question asks for one of them, not both.'],
            ['Unique Unicorns', '独一无二的独角兽', 'Find a rectangle’s perimeter when the area and one side are known, or compare two rectangles. One exact number.'],
            ['Designing a Tiny House', '设计小房子', 'Find the area or the perimeter of a rectangle on a grid. The question says which measure. One exact number of units.'],
        ],
    },
];

function buildLessons(units) {
    const lessons = [];
    let n = 0;
    for (const unit of units) {
        const unitLabel = String(unit.unitNo);
        unit.lessons.forEach((row, index) => {
            n += 1;
            const lessonNo = String(index + 1).padStart(2, '0');
            const [nameEn, nameZh, skill] = row;
            lessons.push({
                lesson_code: `adm-g3-${String(n).padStart(3, '0')}`,
                name_en: `${unitLabel}.${lessonNo} ${nameEn}`,
                name_cn: `${unitLabel}.${lessonNo} ${nameZh}`,
                unit_name_en: unit.unit_en,
                unit_name_zh: unit.unit_zh,
                description: `${skill} This question belongs only to this lesson.`,
                sort_order: n,
                difficulty_avg: Math.min(5, unit.unitNo),
            });
        });
    }
    return lessons;
}

const LESSONS = buildLessons(UNITS);

const AMPLIFY_DESMOS_MATH_G3 = {
    code: 'amplify-desmos-math-g3',
    name_zh: 'Amplify Desmos Math 三年级',
    name_en: 'Amplify Desmos Math Grade 3',
    grade_code: 'G3',
    subject_code: 'math',
    lessons: LESSONS,
};

module.exports = {
    AMPLIFY_DESMOS_MATH_G3,
    UNITS,
};
