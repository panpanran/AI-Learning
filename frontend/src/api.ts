import axios from 'axios'

const API = axios.create({ baseURL: import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000' })

/** FS-20261024-auth-session-ux: survives hard redirect to login */
export const SESSION_EXPIRED_FLAG = 'maxai_session_expired'

const PROTECTED_PREFIXES = ['/app', '/scores', '/history', '/results', '/feedback']

function pathNeedsSessionRedirect(path: string) {
    return PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
}

API.interceptors.response.use(
    (res) => res,
    (err) => {
        const status = err?.response?.status
        if (status === 401 || status === 403) {
            try {
                localStorage.removeItem('token')
                localStorage.removeItem('user')
            } catch { /* ignore */ }
            const path = window.location.pathname || ''
            if (pathNeedsSessionRedirect(path)) {
                try {
                    sessionStorage.setItem(SESSION_EXPIRED_FLAG, '1')
                } catch { /* ignore */ }
                window.location.replace('/')
            }
        }
        return Promise.reject(err)
    }
)

export default API
