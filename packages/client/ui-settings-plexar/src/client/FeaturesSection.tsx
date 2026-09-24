/**
 * Plexar Features section: a compact toggle list over the profile's optional
 * bundles. Each row shows a friendly name with a switch; the description is
 * only a hover tooltip (the `title` attribute), never a permanent expander.
 * The Plexar branding bundle never appears here — it is not a switchable
 * feature.
 */
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { FeaturesLocaleKey } from './locales.ts'
import css from './FeaturesSection.module.css'

/** One row the section renders: a bundle joined with its friendly copy. */
export interface FeatureRow {
  readonly packageName: string
  readonly name: string
  readonly description: string
  readonly enabled: boolean
  /** True while a toggle for this row is crossing the wire. */
  readonly busy: boolean
  /** True for the voice-input bundle while its speech models are not confirmed ready. */
  readonly needsDownload: boolean
}

/** What the section reads and does; `status` mirrors the Host read. */
export interface FeaturesState {
  readonly status: 'idle' | 'loading' | 'ready' | 'unavailable'
  readonly rows: readonly FeatureRow[]
}

/** Registration-side business face the section slot entry injects. */
export interface FeaturesSectionInjected {
  hooks: {
    features: HostObservable<FeaturesState>
  }
  /** Read the Host once the section first renders. */
  ensure: () => void
  /** Put a bundle into, or take it out of, the profile's layer list. */
  setEnabled: (packageName: string, enabled: boolean) => void
  /** Open the Plugins page, where the voice-input bundle's one-time download starts. */
  openDownload: () => void
}

/** Full component props: section owner share plus the registration-side face. */
export type FeaturesSectionComponentProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings.plexar.features'>
  & InjectFace<FeaturesSectionInjected>

/**
 * Render the Features section content column.
 * @param props - composed slot props.
 * @returns the section element tree.
 */
export function FeaturesSection({ t, useFeatures, ensure, setEnabled, openDownload }: FeaturesSectionComponentProps) {
  ensure()
  const state = useFeatures(value => value)

  return (
    <div className={css.section}>
      <h2 className={css.heading}>{t('title')}</h2>
      <p className={css.intro}>{t('intro')}</p>
      {state.status === 'loading' && <p className={css.empty}>{t('loading')}</p>}
      {state.status === 'unavailable' && <p className={css.empty}>{t('unavailable')}</p>}
      {state.status === 'ready' && state.rows.length === 0 && <p className={css.empty}>{t('empty')}</p>}
      {state.status === 'ready' && state.rows.length > 0 && (
        <ul className={css.list}>
          {state.rows.map(row => (
            <li key={row.packageName} className={css.row} title={row.description}>
              <span className={css.name}>{row.name}</span>
              {row.needsDownload ? (
                <button type="button" className={css.downloadLink} onClick={openDownload}>
                  {t('needsDownload')}
                </button>
              ) : row.busy ? (
                <span className={css.busy}>{t('settingUp')}</span>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.enabled}
                  aria-label={row.name}
                  className={css.toggle}
                  data-on={row.enabled ? 'true' : undefined}
                  onClick={() => { setEnabled(row.packageName, !row.enabled) }}
                >
                  <span className={css.thumb} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Plexar Features section copy. */
    'settings.plexar.features': FeaturesLocaleKey
  }
}
