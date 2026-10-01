/**
 * "Use my Chrome": Playwright browser tools that work in the person's own Chrome or Edge through the
 * Plexar Browser Bridge extension, falling back to a browser window of the agent's own.
 *
 * For each new or resumed Session, while the `useMyChrome` feature is on and a Chrome or Edge profile has
 * one of the `extensionIds` extensions installed, the plugin starts a relay on 127.0.0.1, opens the
 * extension's connect page in the person's browser, and waits `connectTimeoutMs` for the extension. Without
 * an install it opens nothing and does not wait. Connected, the Session's Playwright server attaches to the
 * relay's CDP endpoint, passed in its environment; the relay stops when that server closes. Otherwise
 * (feature off, extension not installed, no Chrome or Edge found, or no extension in time) the server
 * launches its own isolated Chromium, visible unless `headless`. A miss
 * prints one install hint to the person through the logger, once per activation; the model sees the
 * same browser tools either way.
 * @module @plexar/dsh-plexar/browser-bridge
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { mountSessionMcp } from '@deepseek-ai/dsh-experimental-browser-use-runtime/mcp'
import type { SessionMcpLaunch } from '@deepseek-ai/dsh-experimental-browser-use-runtime/mcp'
import { playwrightMcpLaunch } from '@deepseek-ai/dsh-experimental-browser-use-playwright-mcp'
import type {} from '@deepseek-ai/dsh-settings'
import { extensionInstalled, findChrome, openInBrowser } from './chrome.ts'
import { CdpRelayServer } from './relay.ts'

export const name = 'plexar-browser-bridge'
export const inject = ['browserUse', 'agents', 'tools', 'systemPrompt']

/** Feature id in the `plexar-feature-toggles` `off` setting that turns the bridge off. */
export const USE_MY_CHROME_FEATURE = 'useMyChrome'

/** Settings namespace holding the Features `off` list. */
const FEATURE_TOGGLES_NS = 'plexar-feature-toggles'

/** Id the Chrome Web Store assigned to the published Plexar Browser Bridge. */
export const PLEXAR_BRIDGE_STORE_EXTENSION_ID = 'gnjeciecdiicngbfdancnklpnnmcekll'

/** Id of a load-unpacked development build, pinned by the manifest key in apps/plexar-browser-extension. */
export const PLEXAR_BRIDGE_EXTENSION_ID = 'cnfgenfphpnhddlefhminclbbjdgkbbd'

/** The line shown to the person when the extension did not connect. */
export const INSTALL_HINT = 'Install Plexar Browser Bridge from plexar.tech/harness/browser to let the agent use your Chrome.'

/** Name shown on the extension's connect page. */
const CLIENT_NAME = 'Plexar Harness'

/** Plugin configuration. */
export interface Config {
  /** Milliseconds to wait for the extension before launching the agent's own browser. */
  connectTimeoutMs: number
  /**
   * Plexar Browser Bridge ids in preference order; the first one installed in any Chrome or Edge profile
   * supplies the connect page and the only origin allowed on /extension.
   */
  extensionIds: string[]
  /** Whether the fallback browser runs without a visible window. */
  headless: boolean
  /** The person's Chrome or Edge executable; omission searches the standard install locations. */
  chromePath?: string
  /** Per-call timeout override in milliseconds; omission uses the MCP client default. */
  toolCallTimeoutMs?: number
}

export const Config: z<Partial<Config>, Config> = z.object({
  connectTimeoutMs: z.natural().min(1).default(20000),
  extensionIds: z.array(z.string().pattern(/^[a-p]{32}$/u)).min(1)
    .default([PLEXAR_BRIDGE_STORE_EXTENSION_ID, PLEXAR_BRIDGE_EXTENSION_ID]),
  headless: z.boolean().default(false),
  chromePath: z.string().pattern(/\S/u),
  toolCallTimeoutMs: z.natural().min(1),
}) as z<Partial<Config>, Config>

/** The relay operations `chooseBrowser` uses. */
export interface BridgeRelay {
  start(): Promise<void>
  establishExtensionConnection(clientName: string, timeoutMs: number, signal?: AbortSignal): Promise<boolean>
  cdpEndpoint(): string
  stop(): void
}

/** Where one Session's browser tools run. */
export type BrowserChoice =
  | { mode: 'attach'; endpoint: string; close: () => void }
  | { mode: 'launch'; extensionMissing: boolean }

/**
 * Decide one Session's browser: the person's own through a connected relay, or a launched one.
 * @param options.useMyChrome - whether the `useMyChrome` feature is on.
 * @param options.installedExtensionId - the id of the installed extension, or undefined; consulted only while the feature is on.
 * @param options.createRelay - creates an unstarted relay for an installed extension id; not called when the
 *   feature is off or none is installed.
 * @param options.timeoutMs - how long to wait for the extension.
 * @param options.signal - aborts the wait; the relay is stopped and the abort reason rethrown.
 * @returns an attachment owning the running relay, or launch with whether the extension was missed.
 */
export async function chooseBrowser(options: {
  useMyChrome: boolean
  installedExtensionId: () => string | undefined
  createRelay: (extensionId: string) => BridgeRelay
  timeoutMs: number
  signal: AbortSignal
}): Promise<BrowserChoice> {
  if (!options.useMyChrome) return { mode: 'launch', extensionMissing: false }
  const extensionId = options.installedExtensionId()
  if (extensionId === undefined) return { mode: 'launch', extensionMissing: true }
  const relay = options.createRelay(extensionId)
  let connected = false
  try {
    await relay.start()
    connected = await relay.establishExtensionConnection(CLIENT_NAME, options.timeoutMs, options.signal)
  } finally {
    if (!connected) relay.stop()
  }
  if (!connected) return { mode: 'launch', extensionMissing: true }
  return { mode: 'attach', endpoint: relay.cdpEndpoint(), close: () => { relay.stop() } }
}

/**
 * Whether the person left "Use my Chrome" on; true when the Features plugin or settings are absent.
 * @param forms - live settings forms (`settings.describe()`), or undefined without a settings service.
 * @returns false only when the `plexar-feature-toggles` `off` setting lists `useMyChrome`.
 */
export function useMyChromeOn(forms: readonly { ns: string; value: unknown }[] | undefined): boolean {
  const value = forms?.find(form => form.ns === FEATURE_TOGGLES_NS)?.value
  const off = typeof value === 'object' && value !== null && 'off' in value ? value.off : undefined
  return !(Array.isArray(off) && off.includes(USE_MY_CHROME_FEATURE))
}

/**
 * Register the Playwright browser provider with a per-Session choice between the person's browser and a launched one.
 * @param ctx - provider context supplying browser use, Agents, tools, and prompt assembly.
 * @param config - the resolved plugin configuration.
 */
export function apply(ctx: Context, config: Config): void {
  // PLEXAR_UNATTENDED (set by `plexar-harness -p`): never attach to the person's Chrome, and keep
  // the launched browser hidden. Each attach opens a connect tab that outlives the run.
  const unattended = process.env.PLEXAR_UNATTENDED === '1'
  const launch = playwrightMcpLaunch({ mode: 'launch', headless: config.headless || unattended })
  let hinted = false
  const prepare = async (_agent: unknown, signal: AbortSignal): Promise<SessionMcpLaunch> => {
    const choice = await chooseBrowser({
      useMyChrome: !unattended && useMyChromeOn(ctx.get('settings')?.describe()),
      timeoutMs: config.connectTimeoutMs,
      signal,
      installedExtensionId: () => config.extensionIds.find(id => extensionInstalled(id)),
      createRelay: extensionId => new CdpRelayServer({
        extensionId,
        openConnectPage: async (url) => {
          const chrome = config.chromePath ?? findChrome()
          if (chrome === undefined) throw new Error('no Chrome or Edge installation found')
          await openInBrowser(chrome, url)
        },
      }),
    })
    if (choice.mode === 'attach') {
      // The endpoint carries the relay token; the child environment keeps it out of process listings.
      const attach = playwrightMcpLaunch({ mode: 'attach', endpoint: choice.endpoint }, { endpointInEnv: true })
      return { args: attach.args, env: attach.env, close: choice.close }
    }
    if (choice.extensionMissing && !hinted) {
      hinted = true
      ctx.logger.warn(INSTALL_HINT)
    }
    return { args: launch.args }
  }
  mountSessionMcp(ctx, {
    name: 'playwright-mcp',
    exclusive: false,
    command: process.execPath,
    args: launch.args,
    env: launch.env,
    prepare,
    ...config.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: config.toolCallTimeoutMs },
  })
}
