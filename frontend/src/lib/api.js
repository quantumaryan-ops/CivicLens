// Thin fetch wrapper. The browser only ever talks to our own backend — never to Gemini.
const configuredBase = import.meta.env.VITE_API_BASE_URL
export const resolveApiBase = (base, isProduction) => (base || (isProduction ? '' : '/api')).replace(/\/+$/, '')
const BASE = resolveApiBase(configuredBase, import.meta.env.PROD)
const TOKEN_KEY = 'civiclens.token'
const REQUEST_TIMEOUT_MS = 60_000

// sessionStorage: the token disappears when the tab closes (a deliberate trade-off against persistent storage).
let token = null
try { token = sessionStorage.getItem(TOKEN_KEY) } catch { /* storage unavailable */ }
let onUnauthorized = () => {}

export const setToken = (t) => {
  token = t
  try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
}
export const getToken = () => token
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

async function fetchWithTimeout(url, options = {}, consume = async (response) => response) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const { signal } = options
  const abort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', abort, { once: true })

  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    return await consume(response)
  } catch (err) {
    if (signal?.aborted) throw err
    if (controller.signal.aborted) {
      throw new ApiError(0, 'request_timeout', 'The CivicLens server took too long to respond. Please try again.')
    }
    if (err instanceof TypeError) {
      throw new ApiError(0, 'network_error', 'Cannot reach the CivicLens server. Is the backend running?')
    }
    throw err
  } finally {
    clearTimeout(timeoutId)
    signal?.removeEventListener('abort', abort)
  }
}

const qs = (params = {}) => {
  const p = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, v) })
  const s = p.toString()
  return s ? `?${s}` : ''
}

async function request(path, { method = 'GET', json, form, query, signal } = {}) {
  if (!BASE) {
    throw new ApiError(
      0,
      'api_not_configured',
      'The CivicLens API URL is not configured for this deployment.',
    )
  }
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  let body
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json) }
  if (form) body = form
  const { res, data } = await fetchWithTimeout(
    `${BASE}${path}${qs(query)}`,
    { method, headers, body, signal },
    async (response) => {
      if (response.status === 204) return { res: response, data: null }
      let payload = null
      try { payload = await response.json() } catch (error) {
        if (error.name === 'AbortError') throw error
      }
      return { res: response, data: payload }
    },
  )
  if (res.status === 204) return null
  if (!res.ok) {
    const e = data?.error || {}
    if (res.status === 401 && token) onUnauthorized()
    throw new ApiError(res.status, e.code || 'http_error', e.message || `Request failed (${res.status})`, e.details)
  }
  return data
}

export const api = {
  meta: () => request('/meta'),
  publicStats: () => request('/stats/public'),
  publicReports: (query, signal) => request('/reports/public', { query, signal }),
  report: (id) => request(`/reports/${id}`),
  login: (email, password) => request('/auth/login', { method: 'POST', json: { email, password } }),
  register: (payload) => request('/auth/register', { method: 'POST', json: payload }),
  me: () => request('/auth/me'),
  updateMe: (json) => request('/auth/me', { method: 'PATCH', json }),
  createDraft: (form) => request('/reports/drafts', { method: 'POST', form }),
  confirm: (json) => request('/reports', { method: 'POST', json }),
  mine: () => request('/reports/mine'),
  support: (id) => request(`/reports/${id}/support`, { method: 'POST' }),
  unsupport: (id) => request(`/reports/${id}/support`, { method: 'DELETE' }),
  officer: {
    queue: (query) => request('/officer/queue', { query }),
    officers: () => request('/officer/officers'),
    action: (id, action, json) => request(`/officer/reports/${id}/${action}`, { method: 'POST', json }),
    analytics: (days) => request('/officer/analytics', { query: { days } }),
    brief: (json) => request('/officer/brief', { method: 'POST', json }),
    latestBrief: () => request('/officer/brief/latest'),
  },
}

// Photos are public for non-rejected reports; fetching with the token also covers the reporter's own rejected ones.
export async function fetchImageBlobUrl(publicId) {
  if (!BASE) {
    throw new ApiError(
      0,
      'api_not_configured',
      'The CivicLens API URL is not configured for this deployment.',
    )
  }
  const { res, blob } = await fetchWithTimeout(
    `${BASE}/reports/${publicId}/image`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    async (response) => ({ res: response, blob: response.ok ? await response.blob() : null }),
  )
  if (!res.ok) throw new ApiError(res.status, 'no_image', 'No photo')
  return URL.createObjectURL(blob)
}
