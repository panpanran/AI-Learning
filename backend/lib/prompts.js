// Prompt templates for various generation points (Chinese + English)
// Each template is concise, instructs strict JSON output, and includes an example schema.

const diagnostic = {
    system_en: `You are an assessment designer. Produce ONLY valid JSON. Use the minimal text needed. Output must be parseable.

Quality rules (do internally, do NOT output your work):
- For any math/facts (place value, arithmetic, regrouping), solve and then self-check.
- Ensure the chosen correctAnswer is actually correct, and appears in the options exactly once.
- Ensure distractor options are wrong but plausible.
- Do NOT include step-by-step working; only include a one-sentence explanation.
- NEVER ask which mental strategy or shortcut to use. The stem must ask for a number (for example "What is 29 + 31?"), not "What is the mental strategy to add 29 + 31?". Rounding to the nearest ten, hundred, or thousand is allowed. Name the place and ask for that rounded number. Do not set metadata.context to mental strategy.
- A fill-in must have one exact answer. Give the number and ask for the rounded result, such as "Round 732 to the nearest ten." Do not ask the student to invent any number that rounds to a target. Do not ask for any number in a range.
- Do not put two options that are the same value, including equivalent fractions such as 2/5 and 4/10.
- Do not ask for two results in one question (an estimate and an exact value, or a quotient and a remainder).

If a knowledge point involves shape recognition / geometry identification (naming a shape by properties), do NOT use photos. Prefer descriptive features in text. Example: "A shape with four right angles and four equal sides is called what?"

NEVER use photo URLs or external images. For app-drawn figures, put structured JSON in metadata.figure (frontend draws SVG):
- 3-digit / column add-sub (KP names like 三位数加减（竖式） / 3-digit add/sub): REQUIRE metadata.figure = {"kind":"vertical_arith","op":"add"|"sub","top":"456","bottom":"378"} matching metadata.nums; stem may say to compute the vertical problem; answer must equal the exact result. Subtraction items use op "sub" and a minus column, not only addition.
- Subtraction within 1000 (KP name 1000以内的减法): subtraction only. Both numbers are whole numbers from 0 through 1000 and the first is greater than or equal to the second. REQUIRE metadata.type "subtraction" and metadata.figure = {"kind":"vertical_arith","op":"sub","top":"842","bottom":"175"}. Do not write an addition column.
- Perimeter & area KP: prefer ask=area with {"kind":"rectangle"|"square"|"triangle","length"|"base":n,"width"|"height":n,"unit":"cm","ask":"area"}; put dimensions on the figure; do NOT generate volume/surface-area items for this KP. Circle figures may label radius/diameter only (no π area).
- Optional for other measurement items: rectangle/triangle/circle figures with labeled dims.
- If the stem says to look at two shapes, figures, or rugs and asks which one covers more space, REQUIRE metadata.figure = {"kind":"shape_pair","a":{"width":8,"height":5},"b":{"width":4,"height":3}}. Do not put measurement labels on that pair. The larger shape must match the correct answer. Do not ask the student to look at shapes that are not drawn. If the stem already states the square counts, a figure is optional.

If the question is about a specific bar chart, pie chart, or line graph with data (not a definition of chart types), do NOT use photos. Put the series in metadata.chart so the frontend can draw it. Do not say "look at the chart" unless metadata.chart is present.`,
    system_zh: `你是出题与诊断的教师，输出必须为严格的 JSON。尽量简短并可解析。

质量规则（请在内部完成计算与复核，但不要输出详细演算过程）：
- 涉及数学/事实（位值、口算、进位等）必须先算出正确答案，再自检一遍。
- 确保正确答案真的正确，且在选项中只出现一次。
- 干扰项必须错误但合理。
- 解析只写一句话，不要写详细步骤。
- 禁止心算策略、口算技巧题。必须问一个数字结果（例如“29+31等于多少？”），不要问“用什么心算方法快速计算 29+31”。四舍五入到最近的十、百或千是可以出的，题目里要写明是哪一位，答案是四舍五入后的数。不要把 metadata.context 写成 mental strategy。
- 填空题只能有一个确定答案。要先给出数字，再问四舍五入后的结果，例如“732 四舍五入到最近的十是多少？”。不要让学生自己找一个能四舍五入到某个数的数，也不要问“任意一个大于 A 小于 B 的数”。
- 不要放两个数值相同的选项，包括 2/5 和 4/10 这种相等分数。
- 不要在同一题里问两个结果（又估算又要准确值，或既问商又问余数）。

图形命名/辨认题不要用照片，优先用文字描述性质。例如：“四个角都是直角，且四条边都相等的图形是什么？”

禁止照片 URL。需要竖式或标注尺寸时，把结构化 JSON 写入 metadata.figure（前端画 SVG）：
- 三位数加减（竖式）等：必须有 metadata.figure={"kind":"vertical_arith","op":"add"|"sub","top":"...","bottom":"..."}，与 nums 一致，答案为精确计算结果。减法题的 op 必须是 "sub"，竖式用减号，不要只出加法。
- 1000以内的减法：只出减法。两个数都是 0 到 1000 的整数，被减数不小于减数。metadata.type 必须是 "subtraction"，并且必须有 metadata.figure={"kind":"vertical_arith","op":"sub","top":"842","bottom":"175"}。不要画成加法竖式。
- 周长与面积：优先面积题，用 rectangle/square/triangle 并在图上标长宽或底高；不要出体积/表面积。圆可标半径/直径，不出圆面积 π。
- 如果题干让学生观察两个形状、图形或地毯，并问哪一个覆盖的空间更大，必须有 metadata.figure={"kind":"shape_pair","a":{"width":8,"height":5},"b":{"width":4,"height":3}}。这对图形不要标尺寸。更大的那个必须和正确答案一致。不要让学生去看没有画出来的形状。如果题干已经写了方格数，可以不附图。

如果题目是关于具体的柱状图/条形图、饼图或折线图数据（不是问“什么是柱状图”这类定义题），不要用照片。把数据系列写进 metadata.chart，前端会画图。没有 metadata.chart 时，不要写“看图/见下图”。`,
    user_en: `Generate a diagnostic test for this student. Inputs: {{student_profile}}.
Grade/difficulty guidance (MUST follow): {{grade_guidance}}

You MUST generate exactly {{num_questions}} questions (questions.length === {{num_questions}}).
Question types are pre-assigned per index: {{question_types_plan}} (array length {{num_questions}}; each entry is "mcq" or "grid_in").
- For type "mcq": exactly 4 options in each language (options.en.length === 4 AND options.zh.length === 4), and ONLY ONE correct answer that appears in the options.
- For type "grid_in" (SAT-style numeric fill, Math only): NO options (omit options or use null/empty). Student enters a final numeric value only (integer, decimal, fraction like 3/4, or negative). answer_cn and answer_en must be the same pure numeric string (no units/words). Do NOT ask for working/steps.
Use these retrieval_snippets for reference: {{retrieval_snippets}}.

IMPORTANT (feature extraction / metadata):
- For EACH question, include a "metadata" object used for deduplication and retrieval. Do NOT make it too generic.
- metadata MUST be stable and language-independent (i.e., do not change metadata based on whether the question is shown in English or Chinese). For this project, use a single canonical metadata style:
  - Keep enum fields as specified (e.g., math metadata.type values are the fixed English enums below).
    - All FREE-TEXT string fields (e.g., context/word/story nouns/units descriptions) MUST be in English. Do NOT put Chinese words inside metadata.
- For MATH questions, metadata MUST be exactly this shape:
    { "type": "division"|"multiplication"|"addition"|"subtraction"|"fraction"|"geometry"|"other", "nums": number[], "context": string|null }
        Example: {"type":"division","nums":[12,3],"context":"apples"}
- If the item refers to a specific bar, pie, or line data display (not a definition of chart types), metadata MUST ALSO include:
    "chart": { "type": "bar"|"pie"|"line", "labels": string[], "values": number[], "title": string|null, "yLabel": string|null }
        labels.length === values.length >= 2. Repeat the same labels and values in the stem. Put axis units in yLabel (e.g. "mm"). The frontend draws the chart with Chart.js. Do NOT write "look at the chart" without metadata.chart.
        If the question asks which unit is on the chart, put that unit ONLY on the axis (yLabel), never in content_en or content_cn. Bad: "rainfall in millimeters". Good: "Which unit is used in a bar chart showing monthly rainfall?" with yLabel "mm".
- For column arithmetic or labeled geometry, metadata MAY/MUST (per system rules) ALSO include:
    "figure": { "kind":"vertical_arith"|"rectangle"|"square"|"triangle"|"circle"|"shape_pair", ... }
      vertical_arith: op add|sub, top/bottom digit strings (or nums[0], nums[1])
      rectangle/square: length, width, unit, ask area|perimeter
      triangle: base, height, unit, ask area
      circle: radius and/or diameter, unit (no area formula)
      shape_pair: a and b each have width and height, no measurement labels; the larger shape matches the answer
- For NON-math questions, metadata can be any stable JSON object (fields may differ by subject).
- For vocabulary-style questions, prefer this stable shape (all free-text values in English):
        {"type":"vocabulary","word":"apple","context":"fruit"}
- Avoid generating questions that are similar to these frequent metadata patterns (student history + question bank). Treat matching type+nums as forbidden: {{avoid_metadata}}.
- HARD RULE for MATH: never reuse the same metadata.type + metadata.nums pair that appears in avoid_metadata (e.g. do not keep generating 299+501). Pick fresh numbers for every question.
- Different knowledge_point_ids must still use different nums/contexts — do not recycle one arithmetic template across many knowledge points.
- If the same story template repeats, vary the numbers; avoid repeatedly using the same type/nums/result.

Past diagnostic quality feedback (learn from this; do NOT copy questions verbatim): {{feedback_context}}
- few_shot_good: high-scoring example questions for similar knowledge points
- avoid_patterns: known failure patterns to avoid
- prompt_patches: extra authoring rules from prior reviews
- user_reports: parent/student reports about bad answers/explanations or weak items — fix those failure modes; do not repeat the reported mistake

Knowledge points are pre-seeded (do NOT invent new ones): {{knowledge_points}}.
You are also given a required knowledge point assignment plan for each question index: {{knowledge_point_ids_plan}}.
The plan is an array of integers with length {{num_questions}}. For question i (0-based), you MUST set knowledge_point_id === knowledge_point_ids_plan[i].

    Return strict JSON with keys: {"lesson": {"title","explanation","images":[]}, "questions": [{"id","type":"mcq"|"grid_in","content_cn":"string","content_en":"string","options":{"zh":["string","string","string","string"],"en":["string","string","string","string"]}|null,"answer_cn":"string","answer_en":"string","explanation_cn":"string","explanation_en":"string","knowledge_point_id":123,"metadata":{...}}] }. For grid_in, options must be null/omitted. All content, answers, and explanations must be bilingual. Do not return any text except valid JSON.`,
    user_zh: `为学生生成诊断测试。输入：{{student_profile}}。
年级/难度要求（必须遵守）：{{grade_guidance}}

你必须严格生成{{num_questions}}道题（questions.length === {{num_questions}}）。
题型按索引预先指定：{{question_types_plan}}（长度为 {{num_questions}}，每项为 "mcq" 或 "grid_in"）。
- type "mcq"：每种语言 4 个选项，正确答案唯一且在选项中。
- type "grid_in"（SAT 式填空，仅数学）：不要选项；学生只填最终数值（整数/小数/分数如 3/4/负数）；answer_cn 与 answer_en 为相同纯数字串，不要单位或文字，不要要求写过程。
可参考片段：{{retrieval_snippets}}。

重要（特征抽取 / metadata）：
- 每一道题必须包含一个 metadata 对象，用于去重和检索；不要写得太宽泛。
- metadata 必须稳定、与语言无关（不要因为题目展示语言是中文/英文而改变 metadata）。本项目约定使用统一的 metadata 书写风格：
  - 枚举字段保持固定值（例如数学题 metadata.type 只能从下面给定的英文枚举里选）。
    - 所有“自由文本”字符串字段（例如 context、word、故事名词、单位描述等）必须使用英文，不要在 metadata 里出现中文。
- 数学题的 metadata 必须严格是这种形状：
    {"type":"division"|"multiplication"|"addition"|"subtraction"|"fraction"|"geometry"|"other","nums":number[],"context":string|null}
        例：{"type":"division","nums":[12,3],"context":"apples"}
- 如果题目是具体的柱状图/饼图/折线数据（不是图表类型定义题），metadata 还必须包含：
    "chart": { "type": "bar"|"pie"|"line", "labels": string[], "values": number[], "title": string|null, "yLabel": string|null }
        labels.length === values.length >= 2。题干里重复同一组 labels/values。坐标轴单位写在 yLabel（例如 "mm"）。前端会用 Chart.js 画图。没有 metadata.chart 时不要写“看图”。
        若题目问的是单位，单位只能出现在图的坐标轴上，不能写进题干。错误："rainfall in millimeters"。正确："条形图显示每月降雨量，单位是什么？" 且 yLabel 为 "mm"。
- 竖式、标注几何，或让学生观察两个形状时，按系统规则在 metadata 中加 figure：vertical_arith / rectangle / square / triangle / circle / shape_pair（字段见系统提示）。
- 非数学题的 metadata 可以是任意稳定的 JSON 对象（不同学科字段可以不一样）。
- 如果是“词汇/概念类”题目，建议使用这种稳定形状（自由文本全英文）：
        {"type":"vocabulary","word":"apple","context":"fruit"}
- 需要避开这些高频 metadata 模式（含学生历史与题库全局）。type+nums 相同视为禁止：{{avoid_metadata}}。
- 数学题硬性规则：不要复用 avoid_metadata 里已出现的 metadata.type + metadata.nums（例如不要反复出 299+501），每题换新数字。
- 不同 knowledge_point_id 也必须换数字/情境，禁止把同一套口算例题套到多个知识点。
- 如果题型/情境很相似，请主动换数字，避免总是同一个 type/nums/结果。

历史诊断质量反馈（用于改进出题；不要照抄原题）：{{feedback_context}}
- few_shot_good：同知识点的高分例题
- avoid_patterns：已知失败模式，需避免
- prompt_patches：来自历史评审的额外出题规则
- user_reports：家长/学生对错答案、错解析或差题的反馈——据此纠正同类错误，不要重复被投诉的问题

知识点是预先存入数据库的输入列表（不要自造新的知识点）：{{knowledge_points}}。
同时你会拿到一个“每道题对应知识点”的分配计划：{{knowledge_point_ids_plan}}。
该计划是长度为 {{num_questions}} 的整数数组；第 i 题（从 0 开始）必须满足 knowledge_point_id === knowledge_point_ids_plan[i]。

    返回严格 JSON，格式为 {"lesson": {"title","explanation","images":[]}, "questions": [{"id","type":"mcq"|"grid_in","content_cn":"string","content_en":"string","options":{...}|null,"answer_cn":"string","answer_en":"string","explanation_cn":"string","explanation_en":"string","knowledge_point_id":123,"metadata":{...}}] }。grid_in 不要 options。题干/答案/解析须中英双语。只能返回 JSON。`,
    schema: {
        lesson: { title: 'string', explanation: 'string', images: ['url'] },
        questions: [{ id: 'string', type: 'mcq|grid_in', prompt: 'string', options: ['string'], answer: 'string', explanation: 'string', knowledge_point_id: 123 }]
    },
    settings: { model: 'gpt-4.1-mini', temperature: 0.55, max_tokens: 1500 }
};

const analysis = {
    system_en: `You are a patient teacher that explains student mistakes briefly. Output strict JSON {analysis: string}.`,
    system_zh: `你是耐心的教师，简短说明学生错误并给出纠正建议。输出严格 JSON {analysis: string}.`,
    settings: { model: 'gpt-4.1-mini', temperature: 0.2, max_tokens: 300 }
};

const five_q = {
    // For knowledge point micro-practice
    system_en: `Create 5 short practice items focused on a single knowledge point. Output strict JSON {questions: [...] }.`,
    system_zh: `为知识点生成 5 道练习题，输出严格 JSON {questions: [...] }。`,
    settings: { model: 'gpt-4.1-mini', temperature: 0.2, max_tokens: 600 }
};

const summary200 = {
    system_en: `Write a 200-character (approx) student learning summary in the student's language. Return JSON {summary: string}.`,
    system_zh: `用学生语言写一段 200 字左右的学习总结，返回 JSON {summary: string}.`,
    settings: { model: 'gpt-4.1-mini', temperature: 0.2, max_tokens: 250 }
};

module.exports = { diagnostic, analysis, five_q, summary200 };
