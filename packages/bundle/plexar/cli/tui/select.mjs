/**
 * Arrow-key choice prompt drawn in place: ↑/↓ move, Enter confirms, a digit picks directly,
 * Esc cancels. The prompt collapses to one summary line when it resolves.
 */
import { pushKeys } from './keys.mjs';
import { PALETTE, bold, cursor, dim, fg } from './term.mjs';

/**
 * @param {{title: string, options: string[], initial?: number, out?: NodeJS.WritableStream}} spec
 * @returns {Promise<number>} chosen index, or -1 when cancelled
 */
export function select({ title, options, initial = 0, out = process.stdout }) {
  let index = initial;
  let drawn = 0;

  const draw = () => {
    const lines = [
      ` ${fg(PALETTE.orange, '!')} ${bold(title)}`,
      ...options.map((option, i) =>
        i === index ? `  ${fg(PALETTE.orange, '›')} ${fg(PALETTE.orange, `${i + 1}. ${option}`)}` : `    ${dim(`${i + 1}.`)} ${option}`,
      ),
      dim('  ↑/↓ to choose · enter to confirm · esc to cancel'),
    ];
    out.write(`${cursor.up(drawn)}\r${cursor.clearDown}${lines.join('\n')}`);
    drawn = lines.length - 1;
  };

  return new Promise((resolve) => {
    out.write(cursor.hide);
    const finish = (choice) => {
      release();
      const summary = choice < 0 ? dim('cancelled') : fg(PALETTE.orange, options[choice]);
      out.write(`${cursor.up(drawn)}\r${cursor.clearDown} ${fg(PALETTE.orange, '!')} ${title} ${dim('›')} ${summary}\n${cursor.show}`);
      resolve(choice);
    };
    const release = pushKeys((text, key) => {
      if (key.name === 'up') index = (index + options.length - 1) % options.length;
      else if (key.name === 'down' || key.name === 'tab') index = (index + 1) % options.length;
      else if (key.name === 'return') return finish(index);
      else if (key.name === 'escape' || (key.ctrl && key.name === 'c')) return finish(-1);
      else if (/^[1-9]$/.test(text) && Number(text) <= options.length) return finish(Number(text) - 1);
      else return;
      draw();
    });
    draw();
  });
}
