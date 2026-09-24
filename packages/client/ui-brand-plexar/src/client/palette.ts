/**
 * Plexar accent palette. The design platform draws its accents (send button, links, focus rings,
 * active states) from the `--dsw-static-deepseek-*` scale; this sheet redefines that scale in the
 * Plexar orange for both themes. Selectors match the platform's own (`body`, `body[data-ds-dark-theme]`)
 * with one extra `html` so this sheet wins regardless of load order.
 */
const SCALE: Record<string, string> = {
  '50': 'rgb(255, 244, 235)',
  '100': 'rgb(255, 233, 212)',
  '200': 'rgb(255, 216, 182)',
  '300': 'rgb(255, 190, 140)',
  '400': 'rgb(255, 160, 90)',
  '450': 'rgb(255, 138, 42)',
  '500': 'rgb(242, 112, 18)',
  '600': 'rgb(204, 92, 14)',
  '700-delete': 'rgb(150, 66, 12)',
  '800': 'rgb(92, 52, 22)',
  '900': 'rgb(62, 38, 20)',
}

const declarations = Object.entries(SCALE).map(([step, value]) => `--dsw-static-deepseek-${step}: ${value};`).join(' ')

/** Stylesheet text applying the Plexar accent scale in light and dark themes. */
export const PLEXAR_PALETTE_CSS = `html body, html body[data-ds-dark-theme] { ${declarations} }`

/**
 * Add the palette sheet to the document.
 * @param doc - the page document.
 * @returns removes the sheet.
 */
export function installPalette(doc: Document): () => void {
  const style = doc.createElement('style')
  style.dataset.plexarPalette = ''
  style.textContent = PLEXAR_PALETTE_CSS
  doc.head.appendChild(style)
  return () => { style.remove() }
}

/**
 * Plexar glassmorphism sheet. Overrides the design platform's surface tokens
 * (`--dsw-specific-sidebar-fill`, `--dsw-specific-input-major`, `--dsw-specific-menu`,
 * `--dsw-alias-bg-layer-2`, `--dsw-alias-toast-bg`) with translucent rgba fills — the
 * sidebar (`SidebarRoot.module.css`) and the settings modal's layer-2 surface pick these
 * up through the variables alone, with no selector needed. `backdrop-filter:
 * blur(...) saturate(140%)` plus hairline borders are added directly to the surfaces
 * that carry a stable, non-hashed hook: the composer card (`[data-composer-card]`),
 * dropdown menus and popovers (`[role=menu]`), the settings modal and other dialogs
 * (`[role=dialog]`), and toasts (`[role=alert]`). `--dsw-alias-bg-base` gets a soft
 * radial Plexar-orange gradient so the blur has visible content behind it.
 * `prefers-reduced-transparency: reduce` restores opaque surfaces and drops the blur.
 */
export const PLEXAR_GLASS_CSS = `
html body {
  --dsw-specific-sidebar-fill: rgba(255, 246, 238, 0.55);
  --dsw-specific-input-major: rgba(255, 255, 255, 0.55);
  --dsw-specific-menu: rgba(255, 255, 255, 0.65);
  --dsw-alias-bg-layer-2: rgba(255, 255, 255, 0.6);
  --dsw-alias-toast-bg: rgba(255, 255, 255, 0.72);
  background-image: radial-gradient(ellipse at top left, rgba(255, 106, 0, 0.08), transparent 60%),
    radial-gradient(ellipse at bottom right, rgba(255, 176, 102, 0.1), transparent 55%);
  background-attachment: fixed;
}

html body[data-ds-dark-theme] {
  --dsw-specific-sidebar-fill: rgba(20, 16, 14, 0.5);
  --dsw-specific-input-major: rgba(32, 27, 24, 0.55);
  --dsw-specific-menu: rgba(28, 24, 21, 0.68);
  --dsw-alias-bg-layer-2: rgba(28, 24, 21, 0.6);
  --dsw-alias-toast-bg: rgba(28, 24, 21, 0.75);
  background-image: radial-gradient(ellipse at top left, rgba(255, 106, 0, 0.14), transparent 60%),
    radial-gradient(ellipse at bottom right, rgba(255, 176, 102, 0.1), transparent 55%);
  background-attachment: fixed;
}

html body [data-composer-card],
html body [role="menu"],
html body [role="dialog"],
html body [role="alert"] {
  backdrop-filter: blur(20px) saturate(140%);
  -webkit-backdrop-filter: blur(20px) saturate(140%);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

html body[data-ds-dark-theme] [data-composer-card],
html body[data-ds-dark-theme] [role="menu"],
html body[data-ds-dark-theme] [role="dialog"],
html body[data-ds-dark-theme] [role="alert"] {
  border-color: rgba(255, 255, 255, 0.1);
}

html body:not([data-ds-dark-theme]) [data-composer-card],
html body:not([data-ds-dark-theme]) [role="menu"],
html body:not([data-ds-dark-theme]) [role="dialog"],
html body:not([data-ds-dark-theme]) [role="alert"] {
  border-color: rgba(0, 0, 0, 0.08);
}

@media (prefers-reduced-transparency: reduce) {
  html body {
    --dsw-specific-sidebar-fill: var(--dsw-static-neutral-bluish-50);
    --dsw-specific-input-major: var(--dsw-static-neutral-bluish-00);
    --dsw-specific-menu: var(--dsw-static-neutral-bluish-00);
    --dsw-alias-bg-layer-2: var(--dsw-static-neutral-bluish-00);
    --dsw-alias-toast-bg: var(--dsw-static-neutral-bluish-800);
    background-image: none;
  }

  html body[data-ds-dark-theme] {
    --dsw-specific-sidebar-fill: var(--dsw-static-neutral-bluish-900);
    --dsw-specific-input-major: var(--dsw-static-neutral-bluish-850);
    --dsw-specific-menu: var(--dsw-static-neutral-bluish-850);
    --dsw-alias-bg-layer-2: var(--dsw-static-neutral-bluish-850);
    --dsw-alias-toast-bg: var(--dsw-static-neutral-bluish-750);
    background-image: none;
  }

  html body [data-composer-card],
  html body [role="menu"],
  html body [role="dialog"],
  html body [role="alert"] {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}
`

/**
 * Add the glassmorphism sheet to the document.
 * @param doc - the page document.
 * @returns removes the sheet.
 */
export function installGlass(doc: Document): () => void {
  const style = doc.createElement('style')
  style.dataset.plexarGlass = ''
  style.textContent = PLEXAR_GLASS_CSS
  doc.head.appendChild(style)
  return () => { style.remove() }
}
