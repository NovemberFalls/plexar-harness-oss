/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Forked from microsoft/playwright@b9a34ac7783a1b6c2e1dfff0c08ac744c048fa59 packages/playwright-core/src/tools/mcp/cdpRelay.ts.
// Plexar changes: the connect page belongs to the configured Plexar Browser Bridge extension; the server listens on
// 127.0.0.1 only; each relay's /cdp and /extension paths end in a fresh 256-bit random token; /extension accepts
// only the configured extension origin and /cdp refuses any browser-page origin; the /extension token admits one handshake and
// expires when the connect wait ends; the extension wait takes an explicit
// timeout and reports a miss instead of throwing; the browser opener is injected. The relay<->extension wire
// protocol (connect URL params mcpRelayUrl, client, protocolVersion, token; protocol v2 messages) is unchanged.
// CDP params and results are untyped JSON relayed between Playwright and the extension, so they stay `any`.

/**
 * WebSocket server that bridges a Playwright CDP client and the Plexar Browser Bridge extension.
 *
 * Endpoints (both on 127.0.0.1, both ending in this relay's random token):
 * - /cdp/<token> - full CDP interface for Playwright
 * - /extension/<token> - extension connection; single use, and expired once the connect wait ends
 * @module @plexar/dsh-plexar/browser-bridge/relay
 */

import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WebSocket, WebSocketServer } from 'ws'
import type { RawData } from 'ws'
import { Deferred, logUnhandledError } from './log.ts'
import { ExtensionProtocolV2 } from './relay-v2.ts'
import * as protocol from './protocol.ts'
import type { ExtensionCommandV2, ExtensionEventsV2 } from './protocol.ts'
import type { CDPMessage } from './browser-model.ts'

/** Relay construction options. */
export interface CdpRelayOptions {
  /** Extension id whose connect page is opened and whose origin may use /extension. */
  extensionId: string
  /** Opens the connect page in the person's browser; rejects when no browser can be started. */
  openConnectPage: (url: string) => Promise<void>
}

interface CDPCommand {
  id: number
  sessionId?: string
  method: string
  params?: any
}

/** Relay between one Playwright CDP client and one extension connection. */
export class CdpRelayServer {
  private readonly _server: Server
  private readonly _wss: WebSocketServer
  private _wsHost = ''
  private readonly _extensionId: string
  private readonly _openConnectPage: (url: string) => Promise<void>
  private readonly _cdpPath: string
  private readonly _extensionPath: string
  /** Set by the first accepted /extension handshake or the end of the connect wait; later handshakes are refused. */
  private _extensionTokenSpent = false
  private _cdpConnection: WebSocket | null = null
  private _extensionConnection: ExtensionConnection | null = null
  private readonly _handler: ExtensionProtocolV2
  private readonly _extensionConnectionPromise = new Deferred()

  /** @param options - extension identity and connect-page opener. */
  constructor(options: CdpRelayOptions) {
    this._extensionId = options.extensionId
    this._openConnectPage = options.openConnectPage
    const sendCommand = (method: string, params: any): Promise<any> => {
      if (!this._extensionConnection) throw new Error('Extension not connected')
      return this._extensionConnection.send(method as keyof ExtensionCommandV2, params)
    }
    this._handler = new ExtensionProtocolV2(sendCommand)

    const token = randomBytes(32).toString('base64url')
    this._cdpPath = `/cdp/${token}`
    this._extensionPath = `/extension/${token}`

    void this._extensionConnectionPromise.catch(logUnhandledError)
    this._server = createServer((_request, response) => {
      response.statusCode = 404
      response.end()
    })
    this._wss = new WebSocketServer({ noServer: true })
    this._server.on('upgrade', (request, socket, head) => {
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      if (!this._allowed(pathname, request)) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        return
      }
      this._wss.handleUpgrade(request, socket, head, (ws) => {
        if (pathname === this._cdpPath) this._handlePlaywrightConnection(ws)
        else this._handleExtensionConnection(ws)
      })
    })
  }

  private _allowed(pathname: string, request: IncomingMessage): boolean {
    const origin = request.headers.origin
    if (pathname === this._cdpPath) return origin === undefined
    if (pathname === this._extensionPath) {
      if (this._extensionTokenSpent || origin !== `chrome-extension://${this._extensionId}`) return false
      this._extensionTokenSpent = true
      return true
    }
    return false
  }

  /** Listen on an ephemeral 127.0.0.1 port. */
  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this._server.once('error', reject)
      this._server.listen(0, '127.0.0.1', () => {
        this._server.off('error', reject)
        resolve()
      })
    })
    this._wsHost = `ws://127.0.0.1:${this.address().port}`
  }

  /** @returns the bound address of a started relay. */
  address(): AddressInfo {
    return this._server.address() as AddressInfo
  }

  /** @returns the CDP WebSocket endpoint Playwright connects to. */
  cdpEndpoint(): string {
    return `${this._wsHost}${this._cdpPath}`
  }

  /** @returns the WebSocket endpoint the extension connects to. */
  extensionEndpoint(): string {
    return `${this._wsHost}${this._extensionPath}`
  }

  /**
   * The extension connect page for this relay.
   * @param clientName - name shown to the person on the connect page.
   * @returns the chrome-extension:// connect URL carrying the relay endpoint.
   */
  connectUrl(clientName: string): string {
    const url = new URL(`chrome-extension://${this._extensionId}/connect.html`)
    url.searchParams.set('mcpRelayUrl', this.extensionEndpoint())
    url.searchParams.set('client', JSON.stringify({ name: clientName }))
    url.searchParams.set('protocolVersion', protocol.VERSION.toString())
    return url.toString()
  }

  /**
   * Open the connect page and wait for the extension to connect and finish its handshake.
   * @param clientName - name shown to the person on the connect page.
   * @param timeoutMs - how long to wait for the extension.
   * @param signal - aborts the wait with its reason.
   * The /extension token expires when this wait ends, whatever the outcome.
   * @returns true once connected; false when the browser could not be opened, the extension
   *   did not connect in time, or it disconnected before its handshake.
   */
  async establishExtensionConnection(clientName: string, timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
    signal?.throwIfAborted()
    try {
      await this._openConnectPage(this.connectUrl(clientName))
    } catch (error) {
      this._extensionTokenSpent = true
      logUnhandledError(error)
      return false
    }
    let timer: NodeJS.Timeout | undefined
    let onAbort: (() => void) | undefined
    const deadline = new Promise<false>((resolve, reject) => {
      timer = setTimeout(() => { resolve(false) }, timeoutMs)
      onAbort = () => { reject(signal?.reason) }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
    const connected = (async () => {
      await this._extensionConnectionPromise
      await this._handler.ready()
      return true as const
    })().catch(() => false as const)
    try {
      return await Promise.race([connected, deadline])
    } finally {
      clearTimeout(timer)
      this._extensionTokenSpent = true
      if (onAbort) signal?.removeEventListener('abort', onAbort)
    }
  }

  /** Close both connections and the server. */
  stop(): void {
    this._closeConnections('Server stopped')
    for (const client of this._wss.clients) client.terminate()
    this._wss.close()
    this._server.close()
    this._server.closeAllConnections()
  }

  private _closeConnections(reason: string): void {
    this._closeCDPConnection(reason)
    this._closeExtensionConnection(reason)
  }

  private _handlePlaywrightConnection(ws: WebSocket): void {
    if (!this._extensionConnection) {
      ws.close(1000, 'Extension not connected')
      return
    }
    if (this._cdpConnection) {
      ws.close(1000, 'Another CDP client already connected')
      return
    }
    this._cdpConnection = ws
    this._handler.connectOverCDP((msg) => { this._sendToCDPClient(msg) })
    ws.on('message', (data: RawData) => {
      let message: CDPCommand
      try {
        message = JSON.parse(rawText(data)) as CDPCommand
      } catch (error) {
        // A malformed Playwright frame has no id to answer; drop it as upstream does.
        logUnhandledError(error)
        return
      }
      void this._handlePlaywrightMessage(message)
    })
    ws.on('close', () => {
      this._closeExtensionConnection('Playwright client disconnected')
    })
    ws.on('error', logUnhandledError)
  }

  private _closeExtensionConnection(reason: string): void {
    this._extensionConnection?.close(reason)
    if (!this._extensionConnectionPromise.isDone()) this._extensionConnectionPromise.reject(new Error(reason))
  }

  private _closeCDPConnection(reason: string): void {
    if (this._cdpConnection?.readyState === WebSocket.OPEN) this._cdpConnection.close(1000, reason)
  }

  private _handleExtensionConnection(ws: WebSocket): void {
    if (this._extensionConnection) {
      ws.close(1000, 'Another extension connection already established')
      return
    }
    this._extensionConnection = new ExtensionConnection(ws)
    this._extensionConnection.onclose = (reason) => {
      this._handler.onExtensionDisconnect(reason)
      this._closeCDPConnection(`Extension disconnected: ${reason}`)
    }
    this._extensionConnection.onmessage = (method, params) => { this._handler.handleExtensionEvent(method, params) }
    this._extensionConnectionPromise.resolve()
  }

  private async _handlePlaywrightMessage(message: CDPCommand): Promise<void> {
    const { id, sessionId, method, params } = message
    const session = sessionId === undefined ? {} : { sessionId }
    try {
      const result: unknown = await this._handleCDPCommand(method, params, sessionId)
      this._sendToCDPClient({ id, ...session, result })
    } catch (error) {
      this._sendToCDPClient({ id, ...session, error: { message: error instanceof Error ? error.message : String(error) } })
    }
  }

  private async _handleCDPCommand(method: string, params: any, sessionId: string | undefined): Promise<any> {
    switch (method) {
      case 'Browser.getVersion':
        return { protocolVersion: '1.3', product: 'Chrome/Extension-Bridge', userAgent: 'CDP-Bridge-Server/1.0.0' }
      case 'Browser.setDownloadBehavior':
        return {}
      default:
        break
    }
    const handled = await this._handler.handleCDPCommand(method, params, sessionId)
    if (handled) return handled.result
    return await this._handler.forwardToExtension(method, params, sessionId)
  }

  private _sendToCDPClient(message: CDPMessage): void {
    this._cdpConnection?.send(JSON.stringify(message))
  }
}

function rawText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString()
  return (data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : data).toString()
}

interface ExtensionResponse {
  id?: number
  method?: string
  params?: any
  result?: any
  error?: string
}

interface PendingCall {
  resolve: (result: any) => void
  reject: (error: Error) => void
  error: Error
}

class ExtensionConnection {
  private readonly _ws: WebSocket
  private readonly _callbacks = new Map<number, PendingCall>()
  private _lastId = 0

  onmessage?: <M extends keyof ExtensionEventsV2>(method: M, params: ExtensionEventsV2[M]['params']) => void
  onclose?: (reason: string) => void

  constructor(ws: WebSocket) {
    this._ws = ws
    this._ws.on('message', (data: RawData) => { this._onMessage(data) })
    this._ws.on('close', (_code: number, reason: Buffer) => { this._onClose(reason) })
    this._ws.on('error', () => { this._dispose() })
  }

  async send<M extends keyof ExtensionCommandV2>(method: M, params: ExtensionCommandV2[M]['params']): Promise<any> {
    if (this._ws.readyState !== WebSocket.OPEN) throw new Error(`Unexpected WebSocket state: ${this._ws.readyState}`)
    const id = ++this._lastId
    this._ws.send(JSON.stringify({ id, method, params }))
    const error = new Error(`Protocol error: ${method}`)
    return new Promise((resolve, reject) => {
      this._callbacks.set(id, { resolve, reject, error })
    })
  }

  close(message: string): void {
    if (this._ws.readyState === WebSocket.OPEN) this._ws.close(1000, message)
  }

  private _onMessage(event: RawData): void {
    let parsedJson: ExtensionResponse
    try {
      parsedJson = JSON.parse(rawText(event)) as ExtensionResponse
    } catch (error) {
      // Malformed JSON from the extension ends the connection, as upstream does.
      logUnhandledError(error)
      this._ws.close()
      return
    }
    try {
      this._handleParsedMessage(parsedJson)
    } catch (error) {
      // A failing event handler ends the connection, as upstream does.
      logUnhandledError(error)
      this._ws.close()
    }
  }

  private _handleParsedMessage(object: ExtensionResponse): void {
    const callback = object.id === undefined ? undefined : this._callbacks.get(object.id)
    if (object.id !== undefined && callback !== undefined) {
      this._callbacks.delete(object.id)
      if (object.error) {
        callback.error.message = object.error
        callback.reject(callback.error)
      } else {
        callback.resolve(object.result)
      }
    } else if (object.id === undefined && object.method !== undefined) {
      this.onmessage?.(object.method as keyof ExtensionEventsV2, object.params)
    }
  }

  private _onClose(reason: Buffer): void {
    this._dispose()
    this.onclose?.(reason.toString())
  }

  private _dispose(): void {
    for (const callback of this._callbacks.values()) callback.reject(new Error('WebSocket closed'))
    this._callbacks.clear()
  }
}
