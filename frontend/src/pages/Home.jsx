import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Calculator, Sparkles } from 'lucide-react'
import { api } from '../lib/api.js'
import { useI18n } from '../i18n/index.jsx'
import { useAuth } from '../lib/auth.jsx'
import { ReportMap, SeverityLegend } from '../components/Map.jsx'
import { DemoTag } from '../components/Badges.jsx'
import { Empty, ErrorState, Spinner } from '../components/ui.jsx'

export default function Home() {
  const { t } = useI18n()
  const { isOfficer } = useAuth()
  const [reports, setReports] = useState({ items: [], loading: true, error: null })
  const [stats, setStats] = useState({ data: null, loading: true, error: null })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    setReports((current) => ({ ...current, loading: true, error: null }))
    setStats((current) => ({ ...current, loading: true, error: null }))
    api.publicReports({ limit: 200 })
      .then((r) => { if (active) setReports({ items: r.items, loading: false, error: null }) })
      .catch((error) => { if (active) setReports((current) => ({ ...current, loading: false, error })) })
    api.publicStats()
      .then((data) => { if (active) setStats({ data, loading: false, error: null }) })
      .catch((error) => { if (active) setStats((current) => ({ ...current, loading: false, error })) })
    return () => { active = false }
  }, [reloadKey])

  const retry = () => setReloadKey((key) => key + 1)

  return (
    <>
      <section className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:py-14">
        <div className="flex flex-col justify-center">
          <h1 className="text-4xl font-semibold sm:text-5xl">{t('home.title')}</h1>
          <p className="mt-4 max-w-xl text-lg text-ink-soft">{t('home.lead')}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to={isOfficer ? '/officer' : '/report'} className="rounded bg-enamel px-6 py-3 font-semibold text-on-enamel hover:brightness-110">
              {isOfficer ? t('nav.queue') : t('home.cta.report')}
            </Link>
            <Link to="/map" className="rounded border border-line bg-surface px-6 py-3 font-semibold hover:border-enamel hover:text-enamel">{t('home.cta.map')}</Link>
          </div>
          {stats.loading && !stats.data && <p className="mt-6 text-sm text-ink-soft" role="status">{t('common.loading')}</p>}
          {stats.error && <div className="mt-6"><ErrorState error={stats.error} t={t} onRetry={retry} /></div>}
          {stats.data && (
            <p className="mt-6 text-sm text-ink-soft">
              {t('home.stats', { open: stats.data.open, resolved: stats.data.resolved_last_30_days })}
              {stats.data.demo_records > 0 && <span className="ml-2 align-middle"><DemoTag /></span>}
            </p>
          )}
          {stats.data?.all_demo && <p className="mt-1 max-w-md text-xs text-ink-soft">{t('home.demo_note')}</p>}
        </div>
        <div className="space-y-2">
          <div className="h-[22rem] overflow-hidden rounded border border-line sm:h-[28rem]" role="region" aria-label={t('home.map_label')}>
            <ReportMap reports={reports.items} />
          </div>
          <SeverityLegend />
          {reports.loading && reports.items.length === 0 && <Spinner label={t('common.loading')} />}
          {reports.error && <ErrorState error={reports.error} t={t} onRetry={retry} />}
          {!reports.loading && !reports.error && reports.items.length === 0 && <Empty title={t('map.empty')} />}
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-semibold">{t('home.how.title')}</h2>
          <p className="mt-2 max-w-2xl text-ink-soft">{t('home.how.lead')}</p>
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="rounded border border-ai/40 p-5">
              <h3 className="flex items-center gap-2 text-xl font-semibold text-ai"><Sparkles className="size-5" aria-hidden />{t('home.ai.title')}</h3>
              <ul className="mt-3 space-y-2 text-sm text-ink-soft">
                {['a', 'b', 'c', 'd'].map((k) => <li key={k} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-ai" aria-hidden />{t(`home.ai.${k}`)}</li>)}
              </ul>
            </div>
            <div className="rounded border border-rule/40 p-5">
              <h3 className="flex items-center gap-2 text-xl font-semibold text-rule"><Calculator className="size-5" aria-hidden />{t('home.rule.title')}</h3>
              <ul className="mt-3 space-y-2 text-sm text-ink-soft">
                {[['severity', 40], ['location', 20], ['community', 20], ['age', 20]].map(([k, w]) => (
                  <li key={k}>
                    <div className="flex justify-between"><span className="font-semibold text-ink">{t(`priority.${k}`)}</span><span>{w}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-rule" style={{ width: `${w * 2.5}%` }} /></div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-ink-soft">{t('home.rule.note')}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-3">
          {['one', 'two', 'three'].map((k, i) => (
            <div key={k}>
              <p className="font-display text-4xl font-semibold text-enamel" aria-hidden>{i + 1}</p>
              <h3 className="mt-1 text-lg font-semibold">{t(`home.step.${k}.title`)}</h3>
              <p className="mt-1 text-sm text-ink-soft">{t(`home.step.${k}.body`)}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
