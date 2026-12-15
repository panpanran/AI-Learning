type Lang = 'zh' | 'en'

function pickBestVoice(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | null {
    if (!voices || !voices.length) return null
    const preferredPrefixes = lang === 'zh' ? ['zh-CN', 'zh-TW', 'zh'] : ['en-US', 'en-GB', 'en']
    for (const prefix of preferredPrefixes) {
        const voice = voices.find((item) => (item.lang || '').toLowerCase().startsWith(prefix.toLowerCase()))
        if (voice) return voice
    }
    return voices[0] || null
}

export function speakText(lang: Lang, text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    const clean = String(text || '').trim()
    if (!clean) return
    const synth = window.speechSynthesis
    try { synth.cancel() } catch { /* ignore */ }
    try { synth.resume() } catch { /* a locked screen pauses the speaker */ }
    const utter = new SpeechSynthesisUtterance(clean)
    utter.lang = lang === 'zh' ? 'zh-CN' : 'en-US'
    const voice = pickBestVoice(synth.getVoices() || [], lang)
    if (voice) utter.voice = voice
    utter.rate = 0.95
    synth.speak(utter)
}

export function requestQuestionNotification() {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return
    if (Notification.permission !== 'default') return
    Notification.requestPermission().catch(() => { /* the browser may refuse */ })
}

export function notifyQuestionsReady(text: string) {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return
    if (Notification.permission !== 'granted') return
    const clean = String(text || '').trim()
    if (!clean) return
    try {
        const notice = new Notification(clean, { tag: 'maxai-questions-ready' })
        notice.onclick = () => {
            try { window.focus() } catch { /* ignore */ }
            notice.close()
        }
    } catch { /* ignore */ }
}
