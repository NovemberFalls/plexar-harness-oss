/** Launch banner: the Plexar knight beside the session facts. */
import { style } from './render.mjs';

const KNIGHT = [
  '       ~~       |  ',
  '     .-==-.     |  ',
  '    /  __  \\    |  ',
  '    | |==| |  --+--',
  '    |  --  |    |  ',
  '     \\____/    /   ',
  '  .--/|  |\\---/    ',
  ' |[+]||  ||        ',
  ' | P ||__||        ',
  '  \\_/ /  \\         ',
  '     /_/\\_\\        ',
];

/**
 * @param {{version: string, model: string, cwd: string, session: string, resumed: boolean}} facts
 * @returns {string} the banner, newline-terminated
 */
export function banner({ version, model, cwd, session, resumed }) {
  const facts = [
    '',
    `${style.bold('Plexar Harness')} ${style.dim(`v${version}`)}`,
    style.dim('coding agent on the Plexar rig'),
    '',
    `${style.dim('model  ')} ${model}`,
    `${style.dim('cwd    ')} ${cwd}`,
    `${style.dim(resumed ? 'resumed' : 'session')} ${session}`,
    '',
    style.dim('/help for commands · Ctrl-C cancels a turn · Ctrl-D exits'),
  ];
  const rows = KNIGHT.map((art, i) => `${style.knight(art)}  ${facts[i] ?? ''}`);
  return `\n${rows.join('\n')}\n\n`;
}
