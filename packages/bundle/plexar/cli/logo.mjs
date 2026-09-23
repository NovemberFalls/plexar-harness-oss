/** Launch header: the Plexar hex mark beside the session facts. */
import { paint, style } from './render.mjs';

// An exclamation mark in a hexagon ("attention"), drawn in half blocks; one 256-color code per row.
const MARK = [
  [' ▄▀█▀▄ ', 44],
  ['█  █  █', 38],
  ['█  ▄  █', 69],
  [' ▀▄▄▄▀ ', 99],
];

/**
 * @param {{version: string, model: string, effort: string, mode: string, cwd: string}} facts
 * @returns {string} the header, newline-terminated
 */
export function header({ version, model, effort, mode, cwd }) {
  const lines = [
    `${style.bold('Plexar Harness')} ${style.dim(`v${version}`)}`,
    `${model} ${style.dim('·')} effort ${effort} ${style.dim('·')} ${mode}`,
    style.dim(cwd),
    '',
  ];
  const rows = MARK.map(([art, code], i) => ` ${paint(code, art)}  ${lines[i]}`);
  return `\n${rows.join('\n')}\n\n`;
}
