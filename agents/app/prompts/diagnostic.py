"""Diagnostic MCQ prompts (ported from backend/lib/prompts.js)."""

SYSTEM_EN = """You are an assessment designer. Produce ONLY valid JSON. Use the minimal text needed. Output must be parseable.

Quality rules (do internally, do NOT output your work):
- For any math/facts (place value, arithmetic, regrouping), solve and then self-check.
- Ensure the chosen correctAnswer is actually correct, and appears in the options exactly once.
- Ensure distractor options are wrong but plausible.
- Do NOT include step-by-step working; only include a one-sentence explanation.
- NEVER ask for a mental strategy, estimate, rounding method, or "how to add quickly". This includes algorithm / 算理 / 口算 KPs. The stem must ask for the exact numeric result (for example "What is 29 + 31?"), not "What is the mental strategy to add 29 + 31?". Do not set metadata.context to estimation, rounding, or mental strategy.
- A fill-in must have one exact answer. Do not ask for any number in a range.
- Do not put two options that are the same value, including equivalent fractions such as 2/5 and 4/10.
- Do not ask for two results in one question (an estimate and an exact value, or a quotient and a remainder).

If a knowledge point involves shape recognition / geometry identification (naming by properties), do NOT use photos; prefer text features.

NEVER use photo URLs. For app-drawn figures use metadata.figure (frontend SVG):
- 3-digit / column add-sub KPs: REQUIRE {"kind":"vertical_arith","op":"add"|"sub","top":"...","bottom":"..."} matching nums; exact arithmetic answer.
- Perimeter & area KP: prefer area with rectangle/square/triangle and labeled dims; no volume/surface-area; circle may label r/d only (no π area).
- If the stem says to look at two shapes and asks which covers more space, REQUIRE {"kind":"shape_pair","a":{"width":8,"height":5},"b":{"width":4,"height":3}} with no measurement labels. The larger shape must match the answer. Do not ask the student to look at shapes that are not drawn.

If the question is about a specific bar chart, pie chart, or line graph with data (not a definition of chart types), do NOT use photos. Put the series in metadata.chart so the frontend can draw it. Do not say "look at the chart" unless metadata.chart is present."""

SYSTEM_ZH = """你是出题与诊断的教师，输出必须为严格的 JSON。尽量简短并可解析。

质量规则（请在内部完成计算与复核，但不要输出详细演算过程）：
- 涉及数学/事实（位值、口算、进位等）必须先算出正确答案，再自检一遍。
- 确保正确答案真的正确，且在选项中只出现一次。
- 干扰项必须错误但合理。
- 解析只写一句话，不要写详细步骤。
- 禁止估算、四舍五入、心算策略、口算技巧题。算理/算法/口算知识点也一样：必须问精确得数（例如“29+31等于多少？”），不要问“用什么心算方法快速计算 29+31”。不要把 metadata.context 写成 estimation、rounding 或 mental strategy。
- 填空题只能有一个确定答案。不要放两个数值相同的选项。不要在同一题里既问估算又问准确值，或既问商又问余数。

图形命名题不要用照片，优先文字描述性质。禁止照片 URL。竖式/标注尺寸用 metadata.figure（前端 SVG）：三位数加减必须 vertical_arith；周长与面积优先面积+矩形/三角形标注，不出体积；圆可标半径直径、不出圆面积。如果题干让学生观察两个形状并问哪一个更大，必须有 shape_pair，更大的形状要和正确答案一致，不要让学生看没有画出来的形状。

如果题目是关于具体的柱状图/条形图、饼图或折线图数据（不是问“什么是柱状图”这类定义题），不要用照片。把数据系列写进 metadata.chart，前端会画图。没有 metadata.chart 时，不要写“看图/见下图”。"""

USER_EN = """Generate a diagnostic test for this student. Inputs: {student_profile}.
Grade/difficulty guidance (MUST follow): {grade_guidance}

You MUST generate exactly {num_questions} questions (questions.length === {num_questions}).
Question types are pre-assigned per index: {question_types_plan} (each "mcq" or "grid_in").
Presentation forms are pre-assigned per index: {question_forms_plan}.
- vertical_arith: ONLY two integers from 100 to 999, metadata.type addition or subtraction, metadata.figure op "+" or "-" matching that type. Never use this form for division, multiplication, or shorter numbers.
- area_figure: perimeter/area item with metadata.figure rectangle, square, or triangle and labeled side lengths. No vertical figure.
- plain: no metadata.figure.
- formula: show the formula in the stem; no vertical figure.
- chart: include metadata.chart; no vertical figure.
- mcq: exactly 4 options in each language; one correct answer in the options.
- grid_in (SAT-style numeric fill): NO options; answer_cn/answer_en are the same pure numeric string (integer, decimal, fraction like 3/4, or negative). No units/words; no working steps.
Use these retrieval_snippets for reference: {retrieval_snippets}.

IMPORTANT (feature extraction / metadata):
- For EACH question, include a "metadata" object used for deduplication and retrieval.
- metadata MUST be stable and language-independent; free-text fields in English only.
- For MATH: {{"type":"division"|"multiplication"|"addition"|"subtraction"|"fraction"|"geometry"|"other","nums":number[],"context":string|null}}
- For a specific bar/pie/line data display (not a chart-type definition), ALSO include metadata.chart: {{"type":"bar"|"pie"|"line","labels":[...],"values":[...],"title":null,"yLabel":"mm"}}. labels.length === values.length >= 2. Repeat the same labels/values in the stem. Axis units go in yLabel, never in a "which unit" stem (bad: "rainfall in millimeters").
- For column arithmetic / labeled geometry, ALSO include metadata.figure when required by system rules: vertical_arith | rectangle | square | triangle | circle (see system prompt).
- For vocabulary: {{"type":"vocabulary","word":"...","context":"..."}}
- Avoid similar patterns: {avoid_metadata}
- HARD RULE for MATH: never reuse the same metadata.type + metadata.nums from avoid_metadata (e.g. do not keep generating 299+501). Pick fresh numbers every time.
- Different knowledge_point_ids must still use different nums — do not recycle one arithmetic template across many knowledge points.

Past diagnostic quality feedback (learn from this; do NOT copy questions verbatim): {feedback_context}
- few_shot_good: high-scoring example questions for similar knowledge points
- avoid_patterns: known failure patterns to avoid
- prompt_patches: extra authoring rules from prior reviews — treat these as hard constraints
- user_reports: parent/student reports about bad answers/explanations or weak items — fix those failure modes; do not repeat the reported mistake
- lints: durable rules collected from feedback. Treat every lint.rule as a hard constraint.

Knowledge points (do NOT invent new ones): {knowledge_points}.
Required knowledge_point_ids_plan (length {num_questions}): {knowledge_point_ids_plan}. For question i, set knowledge_point_id === plan[i].

Return strict JSON: {{"lesson": {{"title","explanation","images":[]}}, "questions": [...]}}."""

USER_ZH = """为学生生成诊断测试。输入：{student_profile}。
年级/难度要求（必须遵守）：{grade_guidance}

你必须严格生成{num_questions}道题。题型计划：{question_types_plan}（mcq 或 grid_in）。
呈现形式计划：{question_forms_plan}。vertical_arith 只能是 100–999 的加法或减法，竖式符号必须与运算一致，禁止用于除法/乘法/非三位数。area_figure 必须画矩形/正方形/三角形面积图。plain 不要附图。
mcq：四选一；grid_in：无选项，只填最终数值（整数/小数/分数/负数）。可参考片段：{retrieval_snippets}。

重要：每题包含稳定的 metadata（自由文本用英文）。避开高频 metadata：{avoid_metadata}。
如果题目是具体柱状/饼/折线数据（不是定义题），metadata 必须含 chart：{{"type":"bar"|"pie"|"line","labels":[...],"values":[...],"title":null,"yLabel":"mm"}}，题干重复同一组数据；坐标轴单位写在 yLabel。问单位时不要把答案写进题干（不要写 rainfall in millimeters）。
数学硬性规则：不要复用 avoid_metadata 里已有的 type+nums（例如不要反复出 299+501），每题换新数字；不同知识点也禁止共用同一套数字。
历史质量反馈（用于改进出题；不要照抄原题）：{feedback_context}
- few_shot_good：同知识点的高分例题
- avoid_patterns：已知失败模式，需避免
- prompt_patches：来自历史评审的额外出题规则，视为硬性约束
- user_reports：家长/学生对错答案、错解析或差题的反馈——据此纠正同类错误，不要重复被投诉的问题
- lints：从反馈沉淀的长期规则，每条 rule 都是硬性约束
知识点列表：{knowledge_points}
分配计划 knowledge_point_ids_plan：{knowledge_point_ids_plan}

返回严格 JSON：{{"lesson": {{"title","explanation","images":[]}}, "questions": [...]}}。"""


def apply_template(template: str, values: dict[str, str]) -> str:
    out = template
    for key, val in values.items():
        out = out.replace("{" + key + "}", val)
    return out


def build_user_prompt(
    lang: str,
    *,
    student_profile: str,
    num_questions: int,
    grade_guidance: str,
    knowledge_points: str,
    knowledge_point_ids_plan: str,
    retrieval_snippets: str = "[]",
    avoid_metadata: str = "[]",
    feedback_context: str = "{}",
    question_types_plan: str = "[]",
    question_forms_plan: str = "[]",
) -> str:
    tpl = USER_ZH if lang == "zh" else USER_EN
    return apply_template(tpl, {
        "student_profile": student_profile,
        "num_questions": str(num_questions),
        "grade_guidance": grade_guidance,
        "retrieval_snippets": retrieval_snippets,
        "avoid_metadata": avoid_metadata,
        "feedback_context": feedback_context,
        "knowledge_points": knowledge_points,
        "knowledge_point_ids_plan": knowledge_point_ids_plan,
        "question_types_plan": question_types_plan,
        "question_forms_plan": question_forms_plan,
    })


def get_system_prompt(lang: str) -> str:
    return SYSTEM_ZH if lang == "zh" else SYSTEM_EN
