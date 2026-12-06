import API from './api'

export type GenerationProgressState = {
    id?: string
    stage: string
    percent: number
    message?: string
    model?: string | null
    error?: string | null
    result?: {
        lessonId?: string
        lesson?: unknown
        questions?: unknown[]
    } | null
}

export async function beginGenerationProgress(
    token: string,
    kind: 'diagnostic' | 'practice',
    onUpdate: (progress: GenerationProgressState) => void,
) {
    const created = await API.post('/api/generation-progress', { token, kind })
    const id = String(created.data.id)
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const poll = async () => {
        if (stopped) return
        try {
            const response = await API.get(`/api/generation-progress/${encodeURIComponent(id)}`, {
                headers: { Authorization: `Bearer ${token}` },
            })
            const progress = response.data as GenerationProgressState
            onUpdate(progress)
            if (progress.stage === 'completed' || progress.stage === 'failed') {
                stopped = true
                return
            }
        } catch {
            // A progress check must never interrupt question generation.
        }
        if (!stopped) timer = setTimeout(poll, 1200)
    }

    onUpdate({ ...created.data, id })
    timer = setTimeout(poll, 300)

    return {
        id,
        stop: () => {
            stopped = true
            if (timer) clearTimeout(timer)
        },
    }
}

export async function fetchGenerationProgress(token: string, id: string) {
    const response = await API.get(`/api/generation-progress/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
    })
    return response.data as GenerationProgressState
}

export function watchGenerationJob(
    token: string,
    id: string,
    onUpdate: (progress: GenerationProgressState) => void,
) {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let resolveDone: (progress: GenerationProgressState) => void = () => {}
    let rejectDone: (err: unknown) => void = () => {}
    const done = new Promise<GenerationProgressState>((resolve, reject) => {
        resolveDone = resolve
        rejectDone = reject
    })

    const finish = (progress: GenerationProgressState) => {
        if (stopped) return
        stopped = true
        document.removeEventListener('visibilitychange', onVisible)
        window.removeEventListener('pageshow', onVisible)
        if (timer) clearTimeout(timer)
        resolveDone(progress)
    }

    const tick = async () => {
        if (stopped) return
        try {
            const progress = await fetchGenerationProgress(token, id)
            if (stopped) return
            onUpdate(progress)
            const hasQuestions = Array.isArray(progress.result?.questions) && progress.result.questions.length > 0
            if (hasQuestions || progress.stage === 'failed') {
                finish(progress)
                return
            }
        } catch (err) {
            const status = (err as { response?: { status?: number } })?.response?.status
            if (status === 404 || status === 401) {
                if (!stopped) {
                    stopped = true
                    document.removeEventListener('visibilitychange', onVisible)
                    window.removeEventListener('pageshow', onVisible)
                    if (timer) clearTimeout(timer)
                    rejectDone(err)
                }
                return
            }
        }
        if (!stopped) {
            const delay = document.visibilityState === 'hidden' ? 4000 : 1200
            timer = setTimeout(tick, delay)
        }
    }

    const onVisible = () => {
        if (stopped || document.visibilityState === 'hidden') return
        if (timer) clearTimeout(timer)
        tick()
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onVisible)
    timer = setTimeout(tick, 300)

    return {
        done,
        stop: () => {
            stopped = true
            document.removeEventListener('visibilitychange', onVisible)
            window.removeEventListener('pageshow', onVisible)
            if (timer) clearTimeout(timer)
        },
    }
}
