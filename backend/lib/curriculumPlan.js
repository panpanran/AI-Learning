'use strict';

const crypto = require('crypto');

/**
 * A textbook lesson is settled after two attempts at 80% or better.
 * Until then, practice stays on that lesson.
 */
function isLessonSettled(stat) {
    if (!stat) return false;
    const total = Number(stat.total) || 0;
    const correct = Number(stat.correct) || 0;
    if (total < 2) return false;
    return correct / total >= 0.8;
}

function byBookOrder(a, b) {
    const sa = a && a.sort_order != null ? Number(a.sort_order) : Number(a && a.id) || 0;
    const sb = b && b.sort_order != null ? Number(b.sort_order) : Number(b && b.id) || 0;
    if (sa !== sb) return sa - sb;
    return (Number(a && a.id) || 0) - (Number(b && b.id) || 0);
}

/**
 * Earliest lesson the student has not yet settled.
 * When every lesson is settled, return the lowest-accuracy lesson.
 */
function pickFrontierLesson(lessons, statsById) {
    const ordered = (Array.isArray(lessons) ? lessons : []).filter((lesson) => lesson && lesson.id != null);
    if (!ordered.length) return null;
    ordered.sort(byBookOrder);
    const lookup = statsById instanceof Map ? statsById : new Map();
    for (const lesson of ordered) {
        if (!isLessonSettled(lookup.get(Number(lesson.id)))) return lesson;
    }
    let weakest = ordered[0];
    let weakestRate = 2;
    for (const lesson of ordered) {
        const stat = lookup.get(Number(lesson.id));
        const total = stat && Number(stat.total) ? Number(stat.total) : 0;
        const correct = stat && Number(stat.correct) ? Number(stat.correct) : 0;
        const rate = total ? correct / total : 1;
        if (rate < weakestRate) {
            weakest = lesson;
            weakestRate = rate;
        }
    }
    return weakest;
}

function planCurriculumLessonIds(lessons, statsById, desiredCount) {
    const lesson = pickFrontierLesson(lessons, statsById);
    const n = Math.max(0, Number(desiredCount) || 0);
    if (!lesson || !n) return [];
    const id = Number(lesson.id);
    return Array.from({ length: n }, () => id);
}

function parseKnowledgePointIds(value) {
    const raw = Array.isArray(value) ? value : [];
    return [...new Set(raw.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))];
}

function shuffleIds(ids) {
    const ordered = ids.slice();
    for (let i = ordered.length - 1; i > 0; i--) {
        const j = crypto.randomInt(0, i + 1);
        const tmp = ordered[i];
        ordered[i] = ordered[j];
        ordered[j] = tmp;
    }
    return ordered;
}

/**
 * Deal question slots at random from the knowledge points the student picked.
 * Each picked point is used once before any point is repeated.
 */
function planRandomKnowledgePointIds(ids, desiredCount) {
    const pool = parseKnowledgePointIds(ids);
    const n = Math.max(0, Number(desiredCount) || 0);
    if (!pool.length || !n) return [];
    const plan = [];
    while (plan.length < n) {
        const bag = shuffleIds(pool);
        for (const id of bag) {
            if (plan.length >= n) break;
            plan.push(id);
        }
    }
    return plan;
}

module.exports = {
    isLessonSettled,
    pickFrontierLesson,
    planCurriculumLessonIds,
    parseKnowledgePointIds,
    planRandomKnowledgePointIds,
};
