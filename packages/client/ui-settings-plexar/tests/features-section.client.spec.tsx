// @vitest-environment jsdom
/** The Features section: toggle rows, hover descriptions, and the download fallback. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FeaturesSection } from '../src/client/FeaturesSection.tsx'
import type { FeatureRow, FeaturesSectionComponentProps, FeaturesState } from '../src/client/FeaturesSection.tsx'
import { featuresEn } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof featuresEn) => featuresEn[key]

const VOICE_ROW: FeatureRow = {
  packageName: '@deepseek-ai/dsh-experimental-voice-input-bundle',
  name: 'Voice input',
  description: 'Speak instead of typing, using an on-device speech model.',
  enabled: false,
  busy: false,
  needsDownload: true,
}

const OTHER_ROW: FeatureRow = {
  packageName: '@deepseek-ai/dsh-unknown-thing',
  name: 'Unknown Thing',
  description: 'A description.',
  enabled: true,
  busy: false,
  needsDownload: false,
}

function renderSection(state: FeaturesState, overrides: Partial<FeaturesSectionComponentProps> = {}) {
  const setEnabled = vi.fn()
  const openDownload = vi.fn()
  const ensure = vi.fn()
  const props = {
    t,
    useFeatures: (selector: (value: FeaturesState) => unknown) => selector(state),
    ensure,
    setEnabled,
    openDownload,
    ...overrides,
  } as FeaturesSectionComponentProps
  render(<FeaturesSection {...props} />)
  return { setEnabled, openDownload, ensure }
}

describe('FeaturesSection', () => {
  it('says so when there are no optional features', () => {
    renderSection({ status: 'ready', rows: [] })
    expect(screen.getByText(featuresEn.empty)).toBeTruthy()
  })

  it('renders a toggle per feature with its description collapsed behind a dropdown', () => {
    renderSection({ status: 'ready', rows: [OTHER_ROW] })
    expect(screen.queryByText('A description.')).toBeNull()
    const toggle = screen.getByRole('switch', { name: 'Unknown Thing' })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    const expander = screen.getByRole('button', { name: featuresEn.showDetails })
    expect(expander.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(expander)
    expect(screen.getByText('A description.')).toBeTruthy()
    expect(screen.getByRole('button', { name: featuresEn.hideDetails }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: featuresEn.hideDetails }))
    expect(screen.queryByText('A description.')).toBeNull()
  })

  it('toggling a row calls setEnabled with the package name and the flipped state', () => {
    const { setEnabled } = renderSection({ status: 'ready', rows: [OTHER_ROW] })
    fireEvent.click(screen.getByRole('switch', { name: 'Unknown Thing' }))
    expect(setEnabled).toHaveBeenCalledWith('@deepseek-ai/dsh-unknown-thing', false)
  })

  it('shows the one-time-download link instead of a toggle when a row needs it', () => {
    const { openDownload } = renderSection({ status: 'ready', rows: [VOICE_ROW] })
    expect(screen.queryByRole('switch')).toBeNull()
    const link = screen.getByText(featuresEn.needsDownload)
    fireEvent.click(link)
    expect(openDownload).toHaveBeenCalled()
  })

  it('calls ensure on mount to trigger the Host read', () => {
    const { ensure } = renderSection({ status: 'loading', rows: [] })
    expect(ensure).toHaveBeenCalled()
    expect(screen.getByText(featuresEn.loading)).toBeTruthy()
  })
})
