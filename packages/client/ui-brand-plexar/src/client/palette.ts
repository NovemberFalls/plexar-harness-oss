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
