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

/** The blank-session headline: the product name in the Plexar orange gradient. */
export function PlexarHeroHeadline() {
  return (
    <span
      style={{
        fontWeight: 600,
        background: 'linear-gradient(90deg, #ff6a00, #ffb066)',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        color: 'transparent',
      }}
    >
      Plexar Harness
    </span>
  )
}

/** The Plexar mark in the Plexar orange, for the blank-session headline. */
export function PlexarHeroMark({ size, className }: { size: number; className?: string | undefined }) {
  return (
    <span className={className} style={{ color: '#ff8a2a', display: 'inline-flex' }}>
      <PlexarBrandMark size={size} />
    </span>
  )
}

/** The Plexar name as plain text so it follows the sidebar's own typography. */
export function PlexarBrandName() {
  return <span style={{ fontWeight: 600, letterSpacing: '0.02em' }}>Plexar Harness</span>
}
