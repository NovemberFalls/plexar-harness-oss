/** What the browser half registers, the Plexar bundle exclusion, and toggling wired to the Remote. */

import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { BundleInfo } from '@deepseek-ai/dsh-api-remotes/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '../src/client/index.ts'
import type { FeaturesSectionInjected } from '../src/client/index.ts'

function ok<T>(value: T) {
  return { ok: true as const, value }
}

const PLEXAR_BUNDLE: BundleInfo = {
  name: '@plexar/dsh-plexar', enabled: true, installed: true, optional: false, removable: false, rows: [], overrides: [],
}

const VOICE_BUNDLE: BundleInfo = {
  name: '@deepseek-ai/dsh-experimental-voice-input-bundle', enabled: false, installed: false, optional: true, removable: true, rows: [], overrides: [],
}

const OTHER_BUNDLE: BundleInfo = {
  name: '@deepseek-ai/dsh-unknown-thing', enabled: true, installed: true, optional: true, removable: true, rows: [], overrides: [],
}

async function benchSlots(bundles: readonly BundleInfo[] = [PLEXAR_BUNDLE, VOICE_BUNDLE, OTHER_BUNDLE]) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  const setBundleEnabled = vi.fn(() => Promise.resolve(ok({ changed: true, application: 'applied', stage: 'enable', target: 'x' })))
  const listBundles = vi.fn(() => Promise.resolve(ok(bundles)))
  const inventory = { list: vi.fn(() => Promise.resolve(ok({ entries: [], managementAvailable: true }))) }
  new TestRemote(ctx, {
    pluginInventory: inventory,
    pluginManager: { listBundles, setBundleEnabled },
  })
  ctx.provide('layout', { selectPanel: vi.fn() } as never)
  return { ctx, slots, listBundles, setBundleEnabled, inventory }
}

/** The Settings shell's section slot, as its owner declares it. */
function declareRoot(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

/** Narrow the registered inject face to the Features section's shape. */
function featuresFace(raw: Record<string, unknown>): FeaturesSectionInjected {
  if (!isFeaturesFace(raw)) throw new Error('features section inject face is missing hooks or ensure')
  return raw
}

function isFeaturesFace(raw: Record<string, unknown>): raw is Record<string, unknown> & FeaturesSectionInjected {
  return typeof raw.ensure === 'function' && typeof raw.hooks === 'object' && raw.hooks !== null
}

describe('ui-settings-plexar apply', () => {
  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.pluginManager', 'remote.pluginInventory', 'layout'])
  })

  it('registers a Features section and a Credits section', async () => {
    const { ctx, slots } = await benchSlots()
    declareRoot(slots)

    await ctx.plugin({ inject: [...inject], apply }).await()

    const entries = slots.entries('settings.section')
    expect(entries).toHaveLength(2)
    const ids = entries.map(entry => entry.options.id)
    expect(ids).toEqual(expect.arrayContaining(['plexar-features', 'plexar-credits']))
    const features = entries.find(entry => entry.options.id === 'plexar-features')!
    expect(resolveSlotLabel(features.options.label)).toBe('Features')
    const credits = entries.find(entry => entry.options.id === 'plexar-credits')!
    expect(resolveSlotLabel(credits.options.label)).toBe('Credits')
  })

  it('excludes the Plexar branding bundle from the Features rows and maps known bundles to friendly copy', async () => {
    const { ctx, slots, listBundles } = await benchSlots()
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()

    const features = slots.entries('settings.section').find(entry => entry.options.id === 'plexar-features')!
    const face = featuresFace(features.inject!())
    face.ensure()
    await vi.waitFor(() => { expect(listBundles).toHaveBeenCalled() })
    await vi.waitFor(() => { expect(face.hooks.features.getSnapshot().status).toBe('ready') })

    const rows = face.hooks.features.getSnapshot().rows
    expect(rows.map(row => row.packageName)).not.toContain('@plexar/dsh-plexar')
    expect(rows.map(row => row.packageName)).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-experimental-voice-input-bundle', '@deepseek-ai/dsh-unknown-thing',
    ]))
    const voice = rows.find(row => row.packageName === '@deepseek-ai/dsh-experimental-voice-input-bundle')!
    expect(voice.name).toBe('Voice input')
    expect(voice.description).toBe('Speak instead of typing, using an on-device speech model.')
    expect(voice.needsDownload).toBe(true)
    const other = rows.find(row => row.packageName === '@deepseek-ai/dsh-unknown-thing')!
    // Unmapped bundles still get a friendly name, never the raw package id.
    expect(other.name).not.toBe('@deepseek-ai/dsh-unknown-thing')
    expect(other.name).toBe('Unknown Thing')
  })

  it('toggling a row calls pluginManager.setBundleEnabled with the row\'s package name', async () => {
    const { ctx, slots, setBundleEnabled } = await benchSlots()
    declareRoot(slots)
    await ctx.plugin({ inject: [...inject], apply }).await()

    const features = slots.entries('settings.section').find(entry => entry.options.id === 'plexar-features')!
    const face = featuresFace(features.inject!())
    face.ensure()
    await vi.waitFor(() => { expect(face.hooks.features.getSnapshot().status).toBe('ready') })

    face.setEnabled('@deepseek-ai/dsh-unknown-thing', false)
    await vi.waitFor(() => { expect(setBundleEnabled).toHaveBeenCalledWith('@deepseek-ai/dsh-unknown-thing', false) })
  })

  it('collapses both sections on teardown', async () => {
    const { ctx, slots } = await benchSlots()
    declareRoot(slots)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(slots.entries('settings.section')).toHaveLength(2)

    await fiber.dispose()

    expect(slots.entries('settings.section')).toHaveLength(0)
  })
})
