import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** The Plexar mark: a hexagonal node with a filled core. */
export function PlexarBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2l8.66 5v10L12 22l-8.66-5V7z" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </svg>
  )
}

/** The Plexar name as plain text so it follows the sidebar's own typography. */
export function PlexarBrandName() {
  return <span style={{ fontWeight: 600, letterSpacing: '0.02em' }}>Plexar Harness</span>
}
