/** Terminal rendering of ACP `session/update` events: thought, answer, tool calls, usage. */

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const sgr = (open, close) => (text) => (color ? `\x1b[${open}m${text}\x1b[${close}m` : String(text));

/** ANSI styles; plain text when stdout is not a TTY or `NO_COLOR` is set. */
export const style = {
  bold: sgr('1', '22'),
  dim: sgr('2', '22'),
  italic: sgr('3', '23'),
  red: sgr('31', '39'),
  green: sgr('32', '39'),
  yellow: sgr('33', '39'),
  cyan: sgr('36', '39'),
  code: sgr('38;5;180', '39'),
};

/**
 * @param {number} code 256-color palette index
 * @param {string} text
 * @returns {string} text in that foreground color, or plain when styling is off
 */
export function paint(code, text) {
  return color ? `\x1b[38;5;${code}m${text}\x1b[39m` : text;
}

const TOOL_OUTPUT_LINES = 4;
const ARG_KEYS = ['file_path', 'path', 'command', 'pattern', 'query', 'url', 'name', 'skill'];

/** Inline markdown: `code`, **bold**. */
function inline(line) {
  return line
    .replace(/`([^`]+)`/g, (_, c) => style.code(c))
    .replace(/\*\*([^*]+)\*\*/g, (_, b) => style.bold(b));
}

function compact(n) {
  if (n >= 100000) return `${Math.round(n / 1000)}K`;
  return n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
}

function toolArgs(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') return '';
  const key = ARG_KEYS.find((k) => typeof rawInput[k] === 'string');
  const value = key ? rawInput[key] : JSON.stringify(rawInput);
  const oneLine = value.replace(/\s+/g, ' ');
  return oneLine.length > 90 ? `${oneLine.slice(0, 87)}...` : oneLine;
}

function toolText(content) {
  if (!Array.isArray(content)) return '';
  return content
    .map((item) => (item?.content?.type === 'text' ? item.content.text : item?.type === 'diff' ? `edited ${item.path}` : ''))
    .filter(Boolean)
    .join('\n')
    .replace(/<\/?(path|type|content)>/g, '')
    .trim();
}

/** Streams one session's updates to a writable stream, one turn at a time. */
export class Renderer {
  /**
   * @param {{out?: NodeJS.WritableStream, showThinking?: boolean}} [options]
   */
  constructor({ out = process.stdout, showThinking = true } = {}) {
    this.out = out;
    this.showThinking = showThinking;
    this.used = 0;
    this.size = 0;
    this.reset();
  }

  /** Clear per-turn state. */
  reset() {
    this.block = null;
    this.pendingLine = '';
    this.inFence = false;
    this.fresh = false;
    this.tools = new Map();
  }

  /** Drop leading whitespace until a block's first visible character. */
  #trimStart(text) {
    if (!this.fresh) return text;
    const trimmed = text.replace(/^\s+/, '');
    if (trimmed) this.fresh = false;
    return trimmed;
  }

  #write(text) {
    this.out.write(text);
  }

  #enter(block) {
    if (this.block === block) return;
    this.#flushLine();
    if (this.block !== null) this.#write('\n');
    this.block = block;
  }

  #flushLine() {
    if (!this.pendingLine) return;
    this.#emitAnswerLine(this.pendingLine, false);
    this.pendingLine = '';
  }

  #emitAnswerLine(line, newline) {
    let text;
    if (/^\s*```/.test(line)) {
      this.inFence = !this.inFence;
      text = style.dim(line);
    } else if (this.inFence) {
      text = style.code(line);
    } else if (/^#{1,6}\s/.test(line)) {
      text = style.bold(line.replace(/^#{1,6}\s/, ''));
    } else {
      text = inline(line);
    }
    this.#write(newline ? `${text}\n` : text);
  }

  /** Render one `session/update` payload. */
  update(update) {
    switch (update.sessionUpdate) {
      case 'agent_thought_chunk': {
        const text = update.content?.type === 'text' ? update.content.text : '';
        if (this.block !== 'thought') {
          this.#enter('thought');
          this.#write(style.dim(this.showThinking ? '✻ ' : '✻ thinking…'));
          this.fresh = true;
        }
        const shown = this.#trimStart(text).replace(/\n{3,}/g, '\n\n');
        if (this.showThinking && shown) this.#write(style.dim(style.italic(shown)));
        break;
      }
      case 'agent_message_chunk': {
        const text = update.content?.type === 'text' ? update.content.text : '';
        if (this.block !== 'answer') {
          this.#enter('answer');
          this.pendingLine = '';
          this.fresh = true;
        }
        const lines = (this.pendingLine + this.#trimStart(text)).split('\n');
        this.pendingLine = lines.pop();
        for (const line of lines) this.#emitAnswerLine(line, true);
        break;
      }
      case 'tool_call': {
        this.#enter(`tool:${update.toolCallId}`);
        this.tools.set(update.toolCallId, update.title);
        this.#write(`${style.cyan('●')} ${style.bold(update.title ?? 'tool')}${style.dim(`(${toolArgs(update.rawInput)})`)}\n`);
        break;
      }
      case 'tool_call_update': {
        if (update.status !== 'completed' && update.status !== 'failed') break;
        const text = toolText(update.content);
        const lines = text ? text.split('\n').map((l) => l.trimEnd()).filter(Boolean) : [update.status];
        const shown = lines.slice(0, TOOL_OUTPUT_LINES);
        const paint = update.status === 'failed' ? style.red : style.dim;
        shown.forEach((line, i) => this.#write(paint(`${i === 0 ? '  ⎿ ' : '    '}${line}`) + '\n'));
        if (lines.length > shown.length) this.#write(style.dim(`    … +${lines.length - shown.length} lines\n`));
        this.block = 'tool-done';
        break;
      }
      case 'usage_update':
        this.used = update.used ?? this.used;
        this.size = update.size ?? this.size;
        break;
      default:
        // Plans, mode and option changes, and future kinds carry nothing this terminal view shows.
        break;
    }
  }

  /** Finish the turn: flush the answer and print the usage line. */
  endTurn(stopReason, elapsedMs) {
    this.#flushLine();
    if (this.block !== null) this.#write('\n');
    const parts = [];
    if (this.size) parts.push(`${compact(this.used)}/${compact(this.size)} ctx (${Math.round((this.used / this.size) * 100)}%)`);
    parts.push(`${(elapsedMs / 1000).toFixed(1)}s`);
    if (stopReason && stopReason !== 'end_turn') parts.push(stopReason === 'cancelled' ? style.yellow('cancelled') : style.yellow(stopReason));
    this.#write(style.dim(`  ${parts.join(' · ')}`) + '\n\n');
    this.reset();
  }
}
