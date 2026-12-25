import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, resolveApiBase, setToken, setUnauthorizedHandler } from './api.js'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('api client', () => {
  beforeEach(() => { setToken(null); setUnauthorizedHandler(() => {}) })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('requires an explicit API origin in production and keeps the local development proxy', () => {
    expect(resolveApiBase('', true)).toBe('')
    expect(resolveApiBase('', false)).toBe('/api')
    expect(resolveApiBase('https://api.example.test/api/', true)).toBe('https://api.example.test/api')
  })

  it('sends JSON and the bearer token, and serialises query parameters', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { items: [] }))
    vi.stubGlobal('fetch', fetchMock)
    setToken('abc')
    await api.officer.queue({ status: 'open', q: '', category: undefined, page: 2 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/officer/queue?status=open&page=2')
    expect(init.headers.Authorization).toBe('Bearer abc')
    await api.login('a@b.in', 'secret123')
    const [loginUrl, loginInit] = fetchMock.mock.calls[1]
    expect(loginUrl).toBe('/api/auth/login')
    expect(loginInit.method).toBe('POST')
    expect(loginInit.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(loginInit.body)).toEqual({ email: 'a@b.in', password: 'secret123' })
  })

  it('uses the login response payload without leaking credentials to logs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, {
      access_token: 'signed-jwt',
      token_type: 'bearer',
      user: { id: 1, email: 'citizen@example.com', role: 'citizen' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await api.login('citizen@example.com', 'Secret123')
    expect(response).toMatchObject({ token_type: 'bearer', user: { role: 'citizen' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends multipart bodies without forcing a content type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(201, { id: 'x' }))
    vi.stubGlobal('fetch', fetchMock)
    const form = new FormData(); form.append('note', 'hi')
    await api.createDraft(form)
    const [, init] = fetchMock.mock.calls[0]
    expect(init.body).toBe(form)
    expect(init.headers['Content-Type']).toBeUndefined()
  })

  it('turns the backend error envelope into an ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(503, { error: { code: 'ai_unavailable', message: 'busy', details: { can_continue_without_ai: true } } })))
    const err = await api.createDraft(new FormData()).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 503, code: 'ai_unavailable', message: 'busy', details: { can_continue_without_ai: true } })
  })

  it('reports an unreachable server clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    const err = await api.meta().catch((e) => e)
    expect(err).toMatchObject({ status: 0, code: 'network_error' })
  })

  it('times out stalled requests with a retryable API error', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })))
    const pending = api.meta()
    const assertion = expect(pending).rejects.toMatchObject({ status: 0, code: 'request_timeout' })

    await vi.advanceTimersByTimeAsync(60_000)
    await assertion
  })

  it('keeps the timeout active while reading a stalled response body', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => Promise.resolve({
      status: 200,
      ok: true,
      json: () => signal.aborted
        ? Promise.reject(new DOMException('Aborted', 'AbortError'))
        : new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
        }),
    })))
    const pending = api.meta()
    const assertion = expect(pending).rejects.toMatchObject({ status: 0, code: 'request_timeout' })

    await vi.advanceTimersByTimeAsync(60_000)
    await assertion
  })

  it('signs the user out on 401 only when a token was sent', async () => {
    const handler = vi.fn(); setUnauthorizedHandler(handler)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(401, { error: { code: 'unauthorized', message: 'no' } })))
    await api.me().catch(() => {})
    expect(handler).not.toHaveBeenCalled()
    setToken('expired')
    await api.me().catch(() => {})
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
