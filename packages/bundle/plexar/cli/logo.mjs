/** Launch header: the Plexar mark (an exclamation mark in a hexagon, orange gradient) beside the session facts. */
import { PALETTE, bold, dim, fg, gradient } from './tui/term.mjs';

// Half-block art, one row per line; each row is colored from deep to light orange, rows get lighter downward.
const MARK = [' ▄▀█▀▄ ', '█  █  █', '█  ▄  █', ' ▀▄▄▄▀ '];
const ROW_COLORS = [
  [PALETTE.orangeDeep, PALETTE.orange],
  [PALETTE.orangeDeep, PALETTE.orange],
  [PALETTE.orange, PALETTE.orangeLight],
  [PALETTE.orange, PALETTE.orangeLight],
];

/**
 * @param {{version: string, model: string, effort: string, mode: string, cwd: string}} facts
 * @returns {string} the header, newline-terminated
 */
export function header({ version, model, effort, mode, cwd }) {
  const lines = [
    `${bold(gradient('Plexar Harness'))} ${dim(`v${version}`)}`,
    `${fg(PALETTE.text, model)} ${dim('·')} effort ${effort} ${dim('·')} ${mode}`,
    dim(cwd),
    '',
  ];
  const rows = MARK.map((art, i) => ` ${gradient(art, ...ROW_COLORS[i])}  ${lines[i]}`);
  return `\n${rows.join('\n')}\n\n`;
}
