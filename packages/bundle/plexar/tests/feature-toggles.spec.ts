/** Which tools the Features `off` setting hides. */

import { describe, expect, it, vi } from 'vitest'
import { apply, hiddenTools } from '../src/feature-toggles.ts'

const FEATURES = { shell: ['bash', 'pwsh'], files: ['read', 'write'], jobs: ['job_output', 'bash'] }

describe('hiddenTools', () => {
  it('hides nothing when every feature is on', () => {
    expect(hiddenTools(FEATURES, [])).toEqual({ tools: [], unknown: [] })
  })

  it('hides every tool of each off feature once', () => {
    expect(hiddenTools(FEATURES, ['shell', 'jobs']).tools).toEqual(['bash', 'pwsh', 'job_output'])
  })

  it('reports an off feature the configuration does not define', () => {
    expect(hiddenTools(FEATURES, ['voice', 'shell'])).toEqual({ tools: ['bash', 'pwsh'], unknown: ['voice'] })
  })
})

describe('apply', () => {
  it('loads a saved setting whose `features` table predates the browser switches', () => {
    // A failed load would drop the `off` setting the browser bridge reads and turn "Use my Chrome" back on.
    const error = vi.fn()
    const ctx = { logger: { error }, inject: () => {}, on: () => {} }
    expect(() => { apply(ctx as never, { features: FEATURES, off: { get: () => ['useMyChrome', 'inAppBrowser'] } } as never) }).not.toThrow()
    expect(error).not.toHaveBeenCalled()
  })

  it('reports an unknown off id instead of failing the load', () => {
    const error = vi.fn()
    const ctx = { logger: { error }, inject: () => {}, on: () => {} }
    expect(() => { apply(ctx as never, { features: FEATURES, off: { get: () => ['voice'] } } as never) }).not.toThrow()
    expect(error).toHaveBeenCalledWith(expect.stringContaining('voice'))
  })
})
