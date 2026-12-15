'use strict';

const { AMPLIFY_DESMOS_MATH_G3 } = require('./amplifyDesmosMathG3');

const BOOKS = [AMPLIFY_DESMOS_MATH_G3];

async function ensureCurriculumTables(pool) {
    await pool.query(`CREATE TABLE IF NOT EXISTS curricula (
        id SERIAL PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name_zh TEXT NOT NULL,
        name_en TEXT NOT NULL,
        grade_code TEXT NOT NULL,
        subject_code TEXT NOT NULL,
        lesson_count INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE
    )`);
    await pool.query('ALTER TABLE knowledge_points ADD COLUMN IF NOT EXISTS curriculum_id INTEGER');
    await pool.query('ALTER TABLE knowledge_points ADD COLUMN IF NOT EXISTS lesson_code TEXT');
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS knowledge_points_lesson_code_uniq
        ON knowledge_points (lesson_code) WHERE lesson_code IS NOT NULL`);
    await pool.query('CREATE INDEX IF NOT EXISTS knowledge_points_curriculum_idx ON knowledge_points (curriculum_id)');
}

async function upsertBook(pool, book) {
    const saved = await pool.query(
        `INSERT INTO curricula (code, name_zh, name_en, grade_code, subject_code, lesson_count, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (code) DO UPDATE SET
            name_zh = EXCLUDED.name_zh,
            name_en = EXCLUDED.name_en,
            grade_code = EXCLUDED.grade_code,
            subject_code = EXCLUDED.subject_code,
            lesson_count = EXCLUDED.lesson_count,
            is_active = TRUE
         RETURNING id`,
        [book.code, book.name_zh, book.name_en, book.grade_code, book.subject_code, book.lessons.length]
    );
    const curriculumId = saved.rows[0].id;
    const gs = await pool.query(
        `SELECT gs.id
         FROM grade_subjects gs
         JOIN grades g ON g.id = gs.grade_id
         JOIN subjects s ON s.id = gs.subject_id
         WHERE g.code = $1 AND s.code = $2
         LIMIT 1`,
        [book.grade_code, book.subject_code]
    );
    const gradeSubjectId = gs.rows[0] ? gs.rows[0].id : null;
    if (!gradeSubjectId) return { curriculumId, seeded: 0, skipped: 'grade_subject missing' };

    for (const lesson of book.lessons) {
        await pool.query(
            `INSERT INTO knowledge_points (
                name_cn, name_en, unit_name_cn, unit_name_en, description,
                difficulty_avg, is_active, sort_order, grade_subject_id, curriculum_id, lesson_code
             ) VALUES ($1,$2,$3,$4,$5,$6, TRUE, $7, $8, $9, $10)
             ON CONFLICT (lesson_code) WHERE lesson_code IS NOT NULL DO UPDATE SET
                name_cn = EXCLUDED.name_cn,
                name_en = EXCLUDED.name_en,
                unit_name_cn = EXCLUDED.unit_name_cn,
                unit_name_en = EXCLUDED.unit_name_en,
                description = EXCLUDED.description,
                difficulty_avg = EXCLUDED.difficulty_avg,
                is_active = TRUE,
                sort_order = EXCLUDED.sort_order,
                grade_subject_id = EXCLUDED.grade_subject_id,
                curriculum_id = EXCLUDED.curriculum_id`,
            [
                lesson.name_cn,
                lesson.name_en,
                lesson.unit_name_zh,
                lesson.unit_name_en,
                lesson.description,
                lesson.difficulty_avg,
                lesson.sort_order,
                gradeSubjectId,
                curriculumId,
                lesson.lesson_code,
            ]
        );
    }
    return { curriculumId, seeded: book.lessons.length };
}

async function ensureCurricula(pool) {
    if (!pool) return;
    await ensureCurriculumTables(pool);
    const results = [];
    for (const book of BOOKS) {
        results.push(await upsertBook(pool, book));
    }
    return results;
}

module.exports = {
    ensureCurricula,
    ensureCurriculumTables,
};
