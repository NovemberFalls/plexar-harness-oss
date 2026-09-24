/**
 * Plexar Settings sections, browser half: a Features toggle list over the
 * profile's optional bundles (excluding the Plexar branding bundle, which is
 * never a switchable feature) and a Credits page. Both register into the
 * `settings.section` slot the same way the shipped General and Built-in
 * plugins sections do.
 *
 * Features reuses the exact `pluginManager` and `pluginInventory` Remote
 * methods the Plugins page uses (`listBundles`, `setBundleEnabled`); it adds
 * no Host-side API of its own. The voice-input bundle's one-time model
 * download is triggered from the Plugins page's own "Download and prepare"
 * action; this package has no Remote method to detect model readiness or
 * start that download directly, so it instead opens the Plugins page, where
 * the existing action lives (`openDownload`).
 */

// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the ctx.remote Context merge.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: ctx.layout, used to open the Plugins page for the download fallback.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { BundleInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { FeaturesSection } from './FeaturesSection.tsx'
import type { FeaturesSectionInjected, FeatureRow, FeaturesState } from './FeaturesSection.tsx'
import { CreditsSection } from './CreditsSection.tsx'
import { KNOWN_FEATURE_BUNDLES, VOICE_INPUT_BUNDLE_NAME, featuresEn, featuresZh, creditsEn, creditsZh } from './locales.ts'
import type { FeaturesLocaleKey } from './locales.ts'

export type { FeatureRow, FeaturesSectionInjected, FeaturesState } from './FeaturesSection.tsx'

/** The plexar branding bundle's exact package id: never a switchable feature. */
const PLEXAR_BUNDLE_NAME = '@plexar/dsh-plexar'

/** The Plugins page's own panel id, opened for the voice-input download fallback. */
const PLUGINS_PANEL_ID = 'plugins' as MainPanelId

/** Dictionary namespace for the Features section. */
const FEATURES_NS = 'settings.plexar.features'
/** Dictionary namespace for the Credits section. */
const CREDITS_NS = 'settings.plexar.credits'

/** Required services (cordis fiber inject). */
export const inject = [
  'slots', 'locale', 'remote', 'remote.pluginManager', 'remote.pluginInventory', 'layout',
]

/**
 * Compact a package name to what a person calls it: the unscoped name
 * without the harness prefixes (mirrors ui-plugin-manager's own `shortName`).
 * @param name - the package name.
 * @returns the unscoped name without the harness prefixes.
 */
function shortName(name: string): string {
  const unscoped = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name
  return unscoped.replace(/^dsh-(?:host-|client-)?/, '')
}

/** Friendly display text for a bundle not in the known-features map: derived from its package id, never the raw id. */
function fallbackName(packageName: string): string {
  return shortName(packageName)
    .split(/[-_]/)
    .filter(part => part.length > 0)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

/** Translate seat for the Features namespace. */
type Translate = (key: FeaturesLocaleKey) => string

/** One bundle read, kept until the next read or locale change invalidates it. */
type BundlesRead = { readonly status: 'loading' | 'unavailable'; readonly bundles?: undefined }
  | { readonly status: 'ready'; readonly bundles: readonly BundleInfo[] }

/**
 * Reads and toggles the profile's optional bundles for the Features section,
 * caching the localized row projection until the read or the locale changes.
 */
class FeaturesController {
  private read: BundlesRead = { status: 'loading' }
  private busy = new Set<string>()
  private loaded = false
  private listeners = new Set<() => void>()
  private cache: { read: BundlesRead; revision: number; state: FeaturesState } | undefined

  constructor(private readonly ctx: ClientContext) {}

  /** Build the face the Features section slot entry injects. */
  inject(t: Translate): FeaturesSectionInjected {
    return {
      hooks: {
        features: {
          getSnapshot: () => this.snapshot(t),
          subscribe: (listener) => {
            this.listeners.add(listener)
            const offLocale = this.ctx.locale.subscribe(listener)
            return () => { this.listeners.delete(listener); offLocale() }
          },
        },
      },
      ensure: () => { if (!this.loaded) { this.loaded = true; void this.load() } },
      setEnabled: (packageName, enabled) => { void this.setEnabled(packageName, enabled) },
      openDownload: () => { this.ctx.layout.selectPanel(PLUGINS_PANEL_ID) },
    }
  }

  private snapshot(t: Translate): FeaturesState {
    const revision = this.ctx.locale.getSnapshot().revision
    if (this.cache !== undefined && this.cache.read === this.read && this.cache.revision === revision) return this.cache.state
    const state = this.project(t)
    this.cache = { read: this.read, revision, state }
    return state
  }

  private project(t: Translate): FeaturesState {
    if (this.read.status !== 'ready') return { status: this.read.status === 'loading' ? 'loading' : 'unavailable', rows: [] }
    const rows: FeatureRow[] = this.read.bundles
      .filter(bundle => bundle.name !== PLEXAR_BUNDLE_NAME)
      .map((bundle): FeatureRow => {
        const known = KNOWN_FEATURE_BUNDLES[bundle.name]
        return {
          packageName: bundle.name,
          name: known === undefined ? fallbackName(bundle.name) : t(known.nameKey),
          description: known === undefined ? '' : t(known.descriptionKey),
          enabled: bundle.enabled,
          busy: this.busy.has(bundle.name),
          // Without a readiness Remote method, the voice-input bundle always
          // routes through the Plugins page's own download flow when off.
          needsDownload: bundle.name === VOICE_INPUT_BUNDLE_NAME && !bundle.enabled,
        }
      })
    return { status: 'ready', rows }
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }

  private async load(): Promise<void> {
    this.read = { status: 'loading' }
    this.notify()
    const inventory = await this.ctx.remote.pluginInventory.list()
    if (!inventory.ok || inventory.value.managementAvailable !== true) {
      this.read = { status: 'unavailable' }
      this.notify()
      return
    }
    const bundles = await this.ctx.remote.pluginManager.listBundles()
    if (!bundles.ok) {
      this.read = { status: 'unavailable' }
      this.notify()
      return
    }
    this.read = { status: 'ready', bundles: bundles.value }
    this.notify()
  }

  private async setEnabled(packageName: string, enabled: boolean): Promise<void> {
    if (this.busy.has(packageName)) return
    this.busy.add(packageName)
    this.notify()
    try {
      await this.ctx.remote.pluginManager.setBundleEnabled(packageName, enabled)
    } finally {
      this.busy.delete(packageName)
      await this.load()
    }
  }
}

/**
 * Mount the Plexar Features and Credits settings sections.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(FEATURES_NS, { en: featuresEn, zh: featuresZh }), 'ui-settings-plexar: features dictionaries')
  ctx.effect(() => ctx.locale.register(CREDITS_NS, { en: creditsEn, zh: creditsZh }), 'ui-settings-plexar: credits dictionaries')
  const tFeatures = ctx.locale.bind(FEATURES_NS)
  const tCredits = ctx.locale.bind(CREDITS_NS)

  const controller = new FeaturesController(ctx)

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'plexar-features',
    order: 20,
    label: () => tFeatures('nav'),
    locale: FEATURES_NS,
    inject: () => controller.inject(tFeatures),
  }, FeaturesSection))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'plexar-credits',
    order: 90,
    label: () => tCredits('nav'),
    locale: CREDITS_NS,
  }, CreditsSection))
}
