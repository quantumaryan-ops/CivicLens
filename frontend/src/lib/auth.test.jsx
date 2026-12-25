// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, getToken, setToken } from './api.js'
import { AuthProvider, useAuth } from './auth.jsx'

vi.mock('../i18n/index.jsx', () => ({ useI18n: () => ({ setLang: vi.fn() }) }))

function AuthState() {
  const { loading, restoreError } = useAuth()
  if (loading) return <p>Loading</p>
  return <p>{restoreError?.message || 'Session checked'}</p>
}

describe('auth session restoration', () => {
  beforeEach(() => {
    sessionStorage.clear()
    setToken(null)
  })

  afterEach(() => vi.restoreAllMocks())

  it('retains the saved token and reports a retryable error when the API is unavailable', async () => {
    setToken('saved-session')
    vi.spyOn(api, 'me').mockRejectedValue(new ApiError(0, 'network_error', 'API unavailable'))

    render(<AuthProvider><AuthState /></AuthProvider>)

    expect(await screen.findByText('API unavailable')).toBeInTheDocument()
    expect(getToken()).toBe('saved-session')
    expect(sessionStorage.getItem('civiclens.token')).toBe('saved-session')
  })

  it('clears the saved token when the backend rejects it as unauthorized', async () => {
    setToken('expired-session')
    vi.spyOn(api, 'me').mockRejectedValue(new ApiError(401, 'unauthorized', 'Session expired'))

    render(<AuthProvider><AuthState /></AuthProvider>)

    expect(await screen.findByText('Session checked')).toBeInTheDocument()
    expect(getToken()).toBeNull()
    expect(sessionStorage.getItem('civiclens.token')).toBeNull()
  })
})
