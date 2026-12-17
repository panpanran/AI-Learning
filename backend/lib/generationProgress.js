'use strict';

const crypto = require('crypto');

const jobs = new Map();
const TTL_MS = 30 * 60 * 1000;

function pruneExpired() {
    const cutoff = Date.now() - TTL_MS;
    for (const [id, job] of jobs.entries()) {
        if (job.updatedAt < cutoff) jobs.delete(id);
    }
}

function createGenerationProgress({ userId, kind }) {
    pruneExpired();
    const id = crypto.randomUUID();
    const now = Date.now();
    const job = {
        id,
        userId: Number(userId),
        kind: kind === 'practice' ? 'practice' : 'diagnostic',
        stage: 'queued',
        percent: 2,
        message: 'Queued',
        createdAt: now,
        updatedAt: now,
    };
    jobs.set(id, job);
    return publicJob(job);
}

function updateGenerationProgress(id, userId, patch) {
    if (!id) return null;
    const job = jobs.get(String(id));
    if (!job || job.userId !== Number(userId)) return null;

    const nextPercent = Number(patch && patch.percent);
    if (Number.isFinite(nextPercent)) {
        job.percent = Math.max(job.percent, Math.min(100, Math.max(0, Math.round(nextPercent))));
    }
    if (patch && patch.stage) job.stage = String(patch.stage);
    if (patch && patch.message) job.message = String(patch.message);
    if (patch && patch.model) job.model = String(patch.model);
    if (patch && patch.error) job.error = String(patch.error);
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'result')) job.result = patch.result;
    job.updatedAt = Date.now();
    return publicJob(job);
}

function claimGenerationRun(id, userId) {
    if (!id) return null;
    const job = jobs.get(String(id));
    if (!job || job.userId !== Number(userId)) return null;
    if (job.stage === 'failed') {
        job.stage = 'queued';
        job.percent = 2;
        job.message = 'Queued';
        job.error = null;
        job.result = null;
        job.running = true;
        job.model = null;
        job.updatedAt = Date.now();
        return { alreadyRunning: false, job: publicJob(job) };
    }
    if (job.running || job.result || job.stage === 'completed') {
        return { alreadyRunning: true, job: publicJob(job) };
    }
    job.running = true;
    job.updatedAt = Date.now();
    return { alreadyRunning: false, job: publicJob(job) };
}

function getGenerationProgress(id, userId) {
    pruneExpired();
    const job = jobs.get(String(id));
    if (!job || job.userId !== Number(userId)) return null;
    return publicJob(job);
}

function publicJob(job) {
    return {
        id: job.id,
        kind: job.kind,
        stage: job.stage,
        percent: job.percent,
        message: job.message,
        model: job.model || null,
        error: job.error || null,
        result: job.result || null,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
    };
}

module.exports = {
    createGenerationProgress,
    updateGenerationProgress,
    getGenerationProgress,
    claimGenerationRun,
};
