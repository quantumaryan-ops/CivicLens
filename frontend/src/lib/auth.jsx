import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js'
import { useI18n } from '../i18n/index.jsx'
import { ErrorState } from '../components/ui.jsx'

const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }) {
  const { setLang } = useI18n()
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(getToken()))
  const [restoreError, setRestoreError] = useState(null)
  const [restoreAttempt, setRestoreAttempt] = useState(0)

  const signOut = useCallback(() => {
    setToken(null)
    setUser(null)
    setRestoreError(null)
    setLoading(false)
  }, [])
  useEffect(() => { setUnauthorizedHandler(signOut) }, [signOut])

  useEffect(() => {
    if (!getToken()) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    api.me()
      .then((currentUser) => {
        if (active) {
          setUser(currentUser)
          setRestoreError(null)
        }
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) {
          setToken(null)
          setUser(null)
          setRestoreError(null)
        } else {
          setRestoreError(error)
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [restoreAttempt])

  const accept = useCallback((res) => {
    setToken(res.access_token)
    setUser(res.user)
    setRestoreError(null)
    if (res.user.preferred_language) setLang(res.user.preferred_language)
    return res.user
  }, [setLang])

  const retryRestore = useCallback(() => {
    setRestoreError(null)
    setLoading(true)
    setRestoreAttempt((attempt) => attempt + 1)
  }, [])

  const value = useMemo(() => ({
    user, loading, restoreError, retryRestore, signOut,
    isOfficer: user?.role === 'officer', isCitizen: user?.role === 'citizen',
    signIn: async (email, password) => accept(await api.login(email, password)),
    signUp: async (payload) => accept(await api.register(payload)),
  }), [user, loading, restoreError, retryRestore, signOut, accept])

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function RequireRole({ role, children }) {
  const { user, loading, restoreError, retryRestore } = useAuth()
  const loc = useLocation()
  const { t } = useI18n()
  if (loading) return <div className="p-10 text-center text-ink-soft" role="status">…</div>
  if (!user && restoreError) {
    return (
      <div className="mx-auto max-w-xl px-4 py-10">
        <ErrorState error={restoreError} t={t} onRetry={retryRestore} />
        <Link className="mt-4 inline-block text-sm font-semibold text-enamel underline" to="/login">
          {t('nav.signin')}
        </Link>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname + loc.search }} replace />
  if (role && user.role !== role) return <Navigate to={user.role === 'officer' ? '/officer' : '/'} replace />
  return children
}
