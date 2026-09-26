/** The Plexar Browser Bridge relay and the per-Session choice between the person's Chrome and a launched browser. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { chooseBrowser, Config, PLEXAR_BRIDGE_EXTENSION_ID, PLEXAR_BRIDGE_STORE_EXTENSION_ID, useMyChromeOn } from '../src/browser-bridge/index.ts'
import { CDP_ENDPOINT_ENV, playwrightMcpLaunch } from '@deepseek-ai/dsh-experimental-browser-use-playwright-mcp'
import { extensionInstalled, userDataDirs } from '../src/browser-bridge/chrome.ts'
import { CdpRelayServer } from '../src/browser-bridge/relay.ts'

const EXTENSION_ORIGIN = `chrome-extension://${PLEXAR_BRIDGE_EXTENSION_ID}`
const relays: CdpRelayServer[] = []

function relay(
  openConnectPage: (url: string) => Promise<void> = () => Promise.resolve(),
  extensionId: string = PLEXAR_BRIDGE_EXTENSION_ID,
): CdpRelayServer {
  const created = new CdpRelayServer({ openConnectPage, extensionId })
  relays.push(created)
  return created
}

/** Open a WebSocket and report whether the upgrade was accepted. */
function connect(url: string, origin?: string): Promise<{ accepted: boolean; ws: WebSocket }> {
  const ws = new WebSocket(url, origin === undefined ? {} : { origin })
  return new Promise((resolve) => {
    ws.once('open', () => { resolve({ accepted: true, ws }) })
    ws.once('error', () => { resolve({ accepted: false, ws }) })
  })
}

/** A fake extension that connects and completes the protocol v2 handshake with no tabs. */
async function fakeExtension(url: string, origin: string = EXTENSION_ORIGIN): Promise<WebSocket> {
  const { accepted, ws } = await connect(url, origin)
  expect(accepted).toBe(true)
  ws.send(JSON.stringify({ method: 'extension.initialized', params: [] }))
  return ws
}

const tempDirs: string[] = []

afterEach(() => {
  for (const created of relays.splice(0)) created.stop()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A temp user-data directory whose profiles hold the given preference files. */
function userData(profiles: Record<string, Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), 'plexar-bridge-'))
  tempDirs.push(dir)
  for (const [profile, files] of Object.entries(profiles)) {
    mkdirSync(join(dir, profile))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, profile, file), text)
  }
  return dir
}

const listing = (id: string): string => JSON.stringify({ extensions: { settings: { [id]: { path: 'x' } } } })

describe('extensionInstalled', () => {
  const id = PLEXAR_BRIDGE_EXTENSION_ID

  it('finds the id in a profile Preferences file', () => {
    const dir = userData({
      'Default': { Preferences: listing('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') },
      'Profile 2': { Preferences: listing(id) },
    })
    expect(extensionInstalled(id, [dir])).toBe(true)
  })

  it('finds the id in Secure Preferences only', () => {
    const dir = userData({ Default: { 'Preferences': listing('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'Secure Preferences': listing(id) } })
    expect(extensionInstalled(id, [dir])).toBe(true)
  })

  it('reports not installed without the id, with malformed JSON, or without the directory', () => {
    const without = userData({ Default: { Preferences: listing('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') } })
    const malformed = userData({ Default: { 'Preferences': '{not json', 'Secure Preferences': '[]' } })
    expect(extensionInstalled(id, [without, malformed, join(without, 'missing')])).toBe(false)
  })

  it('lists the standard Chrome and Edge user-data directories', () => {
    expect(userDataDirs('win32', { LOCALAPPDATA: 'L' }, 'H')).toEqual([
      join('L', 'Google', 'Chrome', 'User Data'),
      join('L', 'Microsoft', 'Edge', 'User Data'),
    ])
    expect(userDataDirs('darwin', {}, 'H')).toEqual([
      join('H', 'Library', 'Application Support', 'Google', 'Chrome'),
      join('H', 'Library', 'Application Support', 'Microsoft Edge'),
    ])
    expect(userDataDirs('linux', {}, 'H')).toEqual([join('H', '.config', 'google-chrome'), join('H', '.config', 'microsoft-edge')])
  })
})

describe('Config', () => {
  it('defaults the extension id and rejects a malformed one', () => {
    expect(Config({}).extensionIds).toEqual([PLEXAR_BRIDGE_STORE_EXTENSION_ID, PLEXAR_BRIDGE_EXTENSION_ID])
    expect(() => Config({ extensionIds: ['not-an-id'] })).toThrow()
    expect(() => Config({ extensionIds: [] })).toThrow()
  })
})

describe('CdpRelayServer', () => {
  it('binds 127.0.0.1 only', async () => {
    const server = relay()
    await server.start()
    expect(server.address().address).toBe('127.0.0.1')
    expect(server.cdpEndpoint()).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/cdp\/[\w-]{43}$/u)
    expect(server.extensionEndpoint()).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/extension\/[\w-]{43}$/u)
  })

  it('gives each relay a fresh token', async () => {
    const first = relay()
    const second = relay()
    await Promise.all([first.start(), second.start()])
    const token = (endpoint: string): string => endpoint.split('/').at(-1)!
    expect(token(first.cdpEndpoint())).not.toBe(token(second.cdpEndpoint()))
  })

  it('refuses a wrong token path and a foreign origin', async () => {
    const server = relay()
    await server.start()
    const base = new URL(server.extensionEndpoint())
    const wrong = `ws://${base.host}/extension/not-the-token`
    expect((await connect(wrong, EXTENSION_ORIGIN)).accepted).toBe(false)
    expect((await connect(`ws://${base.host}/cdp/not-the-token`)).accepted).toBe(false)
    expect((await connect(server.extensionEndpoint(), 'https://example.test')).accepted).toBe(false)
    expect((await connect(server.cdpEndpoint(), 'https://example.test')).accepted).toBe(false)
    const accepted = await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)
    expect(accepted.accepted).toBe(true)
    accepted.ws.close()
  })

  it('opens a connect page carrying the pinned extension id and the relay URL', async () => {
    const opened: string[] = []
    const server = relay(async (url) => { opened.push(url) })
    await server.start()
    await server.establishExtensionConnection('Plexar Harness', 1)
    expect(opened).toHaveLength(1)
    const url = new URL(opened[0]!)
    expect(url.protocol).toBe('chrome-extension:')
    expect(url.host).toBe(PLEXAR_BRIDGE_EXTENSION_ID)
    expect(url.pathname).toBe('/connect.html')
    expect(url.searchParams.get('mcpRelayUrl')).toBe(server.extensionEndpoint())
    expect(url.searchParams.get('protocolVersion')).toBe('2')
    expect(JSON.parse(url.searchParams.get('client')!)).toEqual({ name: 'Plexar Harness' })
    expect(url.searchParams.has('token')).toBe(false)
  })

  it('uses the configured extension id for the connect page and the origin check', async () => {
    const other = 'abcdefghijklmnopabcdefghijklmnop'
    const opened: string[] = []
    const server = relay(async (url) => { opened.push(url) }, other)
    await server.start()
    expect((await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)).accepted).toBe(false)
    const accepted = await connect(server.extensionEndpoint(), `chrome-extension://${other}`)
    expect(accepted.accepted).toBe(true)
    accepted.ws.close()
    await server.establishExtensionConnection('Plexar Harness', 1)
    expect(new URL(opened[0]!).host).toBe(other)
  })

  it('accepts one /extension handshake per token and refuses every later one', async () => {
    const server = relay()
    await server.start()
    const first = await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)
    expect(first.accepted).toBe(true)
    first.ws.close()
    await new Promise<void>((resolve) => { first.ws.once('close', () => { resolve() }) })
    expect((await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)).accepted).toBe(false)
  })

  it('expires the /extension token when the connect wait times out', async () => {
    const server = relay()
    await server.start()
    expect(await server.establishExtensionConnection('Plexar Harness', 1)).toBe(false)
    expect((await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)).accepted).toBe(false)
  })
})

describe('chooseBrowser', () => {
  it('attaches to the relay once the extension connects', async () => {
    let server!: CdpRelayServer
    const choice = await chooseBrowser({
      useMyChrome: true,
      installedExtensionId: () => PLEXAR_BRIDGE_EXTENSION_ID,
      timeoutMs: 5000,
      signal: new AbortController().signal,
      createRelay: () => {
        server = relay(async (url) => { void fakeExtension(new URL(url).searchParams.get('mcpRelayUrl')!) })
        return server
      },
    })
    expect(choice).toMatchObject({ mode: 'attach', endpoint: server.cdpEndpoint() })
  })

  it('passes the relay endpoint to the Playwright server in its environment, not its arguments', () => {
    const endpoint = 'ws://127.0.0.1:1/cdp/secret-token'
    const launch = playwrightMcpLaunch({ mode: 'attach', endpoint }, { endpointInEnv: true })
    expect(launch.args.join(' ')).not.toContain('secret-token')
    expect(launch.env[CDP_ENDPOINT_ENV]).toBe(endpoint)
  })

  it('opens the relay for the installed extension id it was given', async () => {
    let createdFor: string | undefined
    const choice = await chooseBrowser({
      useMyChrome: true,
      installedExtensionId: () => PLEXAR_BRIDGE_STORE_EXTENSION_ID,
      timeoutMs: 5000,
      signal: new AbortController().signal,
      createRelay: (id) => {
        createdFor = id
        return relay(async (url) => { void fakeExtension(new URL(url).searchParams.get('mcpRelayUrl')!, `chrome-extension://${id}`) }, id)
      },
    })
    expect(createdFor).toBe(PLEXAR_BRIDGE_STORE_EXTENSION_ID)
    expect(choice.mode).toBe('attach')
    if (choice.mode === 'attach') choice.close()
  })

  it('falls back to launch when the extension never connects', async () => {
    let server!: CdpRelayServer
    const choice = await chooseBrowser({
      useMyChrome: true,
      installedExtensionId: () => PLEXAR_BRIDGE_EXTENSION_ID,
      timeoutMs: 50,
      signal: new AbortController().signal,
      createRelay: () => (server = relay()),
    })
    expect(choice).toEqual({ mode: 'launch', extensionMissing: true })
    expect((await connect(server.extensionEndpoint(), EXTENSION_ORIGIN)).accepted).toBe(false)
  })

  it('falls back to launch when no browser can be opened', async () => {
    const choice = await chooseBrowser({
      useMyChrome: true,
      installedExtensionId: () => PLEXAR_BRIDGE_EXTENSION_ID,
      timeoutMs: 5000,
      signal: new AbortController().signal,
      createRelay: () => relay(() => Promise.reject(new Error('no Chrome or Edge installation found'))),
    })
    expect(choice).toEqual({ mode: 'launch', extensionMissing: true })
  })

  it('launches without starting a relay when the switch is off', async () => {
    const off = useMyChromeOn([{ ns: 'plexar-feature-toggles', value: { off: ['shell', 'useMyChrome'] } }])
    expect(off).toBe(false)
    let created = false
    const choice = await chooseBrowser({
      useMyChrome: off,
      installedExtensionId: () => PLEXAR_BRIDGE_EXTENSION_ID,
      timeoutMs: 5000,
      signal: new AbortController().signal,
      createRelay: () => { created = true; return relay() },
    })
    expect(choice).toEqual({ mode: 'launch', extensionMissing: false })
    expect(created).toBe(false)
  })

  it('launches at once without opening a browser when the extension is not installed', async () => {
    const spawned: string[] = []
    const started = Date.now()
    const choice = await chooseBrowser({
      useMyChrome: true,
      installedExtensionId: () => undefined,
      timeoutMs: 20000,
      signal: new AbortController().signal,
      createRelay: () => relay(async (url) => { spawned.push(url) }),
    })
    expect(choice).toEqual({ mode: 'launch', extensionMissing: true })
    expect(spawned).toEqual([])
    expect(relays).toHaveLength(0)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('treats the switch as on by default', () => {
    expect(useMyChromeOn(undefined)).toBe(true)
    expect(useMyChromeOn([{ ns: 'plexar-feature-toggles', value: {} }])).toBe(true)
    expect(useMyChromeOn([{ ns: 'plexar-feature-toggles', value: { off: ['shell'] } }])).toBe(true)
  })
})
