#!/usr/bin/env node
/**
 * `plexar-harness`: interactive terminal client for Plexar Harness.
 * Runs the `plexar-acp` profile in the current folder and speaks ACP to it, so sessions are the same
 * ones Studio and the Web UI list. Reference: docs/plexar/08-cli.md.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { HarnessRuntime } from './acp.mjs';
import { banner } from './knight.mjs';
import { Renderer, style } from './render.mjs';

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const EFFORTS = { off: 'off', high: 'high', default: '' };

const HELP = `Usage: plexar-harness [options] [prompt]

  plexar-harness                interactive session in the current folder
  plexar-harness "task"         interactive, starting with this prompt
  plexar-harness -p "task"      one turn, print the answer, exit
  plexar-harness -c             resume the newest session in this folder
  plexar-harness --resume <id>  resume a session by id

Options:
  -p, --print         run one turn non-interactively and exit
  -c, --continue      resume the newest session in this folder
  -r, --resume <id>   resume the given session
  -e, --effort <lvl>  reasoning effort: off | high | default
      --read-only     ask before every write (DSH_PERMISSION_MODE=read-only)
      --no-thinking   collapse thinking to one line
      --cwd <dir>     workspace folder (default: current folder)
  -v, --version       print the version
  -h, --help          print this help
`;

const COMMANDS = `Commands:
  /help                 this list
  /new                  start a fresh session
  /sessions             list resumable sessions in this folder
  /resume <n|id>        resume a listed session
  /model [value]        show or set the model
  /effort [off|high|default]  show or set reasoning effort
  /thinking [on|off]    show or collapse thinking
  /clear                clear the screen
  /exit                 quit (Ctrl-D also quits)
`;

function parseCli() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      print: { type: 'boolean', short: 'p' },
      continue: { type: 'boolean', short: 'c' },
      resume: { type: 'string', short: 'r' },
      effort: { type: 'string', short: 'e' },
      'read-only': { type: 'boolean' },
      'no-thinking': { type: 'boolean' },
      cwd: { type: 'string' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.effort !== undefined && !(values.effort in EFFORTS)) {
    throw new Error(`--effort must be one of ${Object.keys(EFFORTS).join(', ')}`);
  }
  return { ...values, prompt: positionals.join(' ').trim() };
}

function optionLabel(configOptions, id) {
  const option = configOptions?.find((o) => o.id === id);
  if (!option) return '?';
  const flat = option.options.flatMap((o) => o.options ?? [o]);
  return flat.find((o) => o.value === option.currentValue)?.name ?? (option.currentValue || 'default');
}

function optionValues(configOptions, id) {
  const option = configOptions?.find((o) => o.id === id);
  return option ? option.options.flatMap((o) => o.options ?? [o]) : [];
}

class App {
  constructor(args) {
    this.args = args;
    this.interactive = !args.print;
    this.renderer = new Renderer({ showThinking: this.interactive && !args['no-thinking'] });
    this.runtime = new HarnessRuntime({
      workspace: args.cwd ?? process.cwd(),
      env: args['read-only'] ? { DSH_PERMISSION_MODE: 'read-only' } : {},
    });
    this.sessionId = null;
    this.configOptions = [];
    this.busy = false;
    this.queue = [];
    this.listed = [];
    this.rl = null;
    this.closing = false;
  }

  async run() {
    if (this.interactive) process.stdout.write(style.dim('starting Plexar Harness…\r'));
    this.runtime.on('update', (sessionId, update) => {
      if (sessionId === this.sessionId) this.renderer.update(update);
    });
    this.runtime.on('permission', (params, reply) => this.askPermission(params, reply));
    this.runtime.on('exit', (code) => {
      if (!this.closing) {
        process.stderr.write(style.red(`\nharness exited (${code}): ${this.runtime.stderrTail.slice(-5).join('\n')}\n`));
        process.exit(1);
      }
    });
    await this.runtime.start();
    const resumed = await this.openSession();
    if (this.args.effort !== undefined) await this.setOption('reasoning_effort', EFFORTS[this.args.effort], false);

    if (!this.interactive) {
      const text = this.args.prompt || (await readStdin());
      if (!text) throw new Error('-p needs a prompt argument or stdin');
      const result = await this.turn(text);
      await this.shutdown();
      process.exitCode = result.stopReason === 'end_turn' ? 0 : 1;
      return;
    }

    process.stdout.write(
      banner({
        version: VERSION,
        model: optionLabel(this.configOptions, 'model'),
        cwd: this.runtime.workspace,
        session: this.sessionId,
        resumed,
      }),
    );
    this.startRepl();
    if (this.args.prompt) this.enqueue(this.args.prompt);
    else this.rl.prompt();
  }

  async openSession() {
    let id = this.args.resume;
    if (!id && this.args.continue) {
      id = (await this.runtime.listSessions()).sessions?.[0]?.sessionId;
      if (!id) process.stderr.write(style.yellow('no earlier session in this folder; starting a new one\n'));
    }
    if (id) {
      const result = await this.runtime.resumeSession(id);
      this.sessionId = id;
      this.configOptions = result?.configOptions ?? this.configOptions;
      return true;
    }
    const created = await this.runtime.newSession();
    this.sessionId = created.sessionId;
    this.configOptions = created.configOptions ?? [];
    return false;
  }

  startRepl() {
    this.rl = createInterface({ input: process.stdin, output: process.stdout, prompt: style.knight('› '), historySize: 500 });
    let lastInterrupt = 0;
    this.rl.on('line', (line) => this.enqueue(line));
    this.rl.on('SIGINT', () => {
      if (this.busy) {
        this.runtime.cancel(this.sessionId);
        process.stdout.write(style.yellow('\n  cancelling…\n'));
        return;
      }
      if (Date.now() - lastInterrupt < 2000) return this.exit();
      lastInterrupt = Date.now();
      this.rl.write(null, { ctrl: true, name: 'u' });
      process.stdout.write(style.dim('\n(press Ctrl-C again to exit)\n'));
      this.rl.prompt();
    });
    this.rl.on('close', () => {
      this.stdinClosed = true;
      if (!this.busy && this.queue.length === 0) this.exit();
    });
  }

  enqueue(line) {
    this.queue.push(line);
    if (!this.busy) void this.drain();
  }

  async drain() {
    this.busy = true;
    while (this.queue.length > 0) {
      const line = this.queue.shift().trim();
      if (!line) continue;
      try {
        if (line.startsWith('/')) await this.command(line);
        else await this.turn(line);
      } catch (error) {
        process.stdout.write(style.red(`  ${error.message}\n\n`));
      }
    }
    this.busy = false;
    if (this.stdinClosed) return this.exit();
    this.rl.prompt();
  }

  async turn(text) {
    const started = Date.now();
    this.renderer.reset();
    if (this.interactive) process.stdout.write('\n');
    const result = await this.runtime.prompt(this.sessionId, text);
    this.renderer.endTurn(result?.stopReason, Date.now() - started);
    return result ?? {};
  }

  async command(line) {
    const [name, ...rest] = line.slice(1).split(/\s+/);
    const arg = rest.join(' ');
    const say = (text) => process.stdout.write(`${text}\n`);
    switch (name) {
      case 'help':
      case '?':
        return say(COMMANDS);
      case 'exit':
      case 'quit':
        return this.exit();
      case 'clear':
        return console.clear();
      case 'new': {
        const created = await this.runtime.newSession();
        this.sessionId = created.sessionId;
        this.configOptions = created.configOptions ?? this.configOptions;
        return say(style.dim(`  new session ${this.sessionId}\n`));
      }
      case 'sessions': {
        this.listed = ((await this.runtime.listSessions()).sessions ?? []).slice(0, 15);
        if (this.listed.length === 0) return say(style.dim('  no resumable sessions in this folder\n'));
        this.listed.forEach((s, i) => say(`  ${style.bold(String(i + 1).padStart(2))}  ${s.sessionId}${s.title ? `  ${s.title}` : ''}`));
        return say(style.dim('\n  /resume <n> to open one; the open session is not listed\n'));
      }
      case 'resume': {
        if (!arg) return say(style.yellow('  /resume <n|id>; see /sessions\n'));
        const id = /^\d+$/.test(arg) ? this.listed[Number(arg) - 1]?.sessionId : arg;
        if (!id) return say(style.yellow('  no such entry; run /sessions first\n'));
        const result = await this.runtime.resumeSession(id);
        this.sessionId = id;
        this.configOptions = result?.configOptions ?? this.configOptions;
        return say(style.dim(`  resumed ${id}\n`));
      }
      case 'model': {
        const values = optionValues(this.configOptions, 'model');
        if (!arg) {
          say(`  model: ${style.bold(optionLabel(this.configOptions, 'model'))}`);
          values.forEach((v) => say(style.dim(`    ${v.name}  ${v.value}`)));
          return say('');
        }
        const match = values.find((v) => v.value === arg || v.name.toLowerCase() === arg.toLowerCase());
        if (!match) return say(style.yellow(`  unknown model ${arg}\n`));
        return this.setOption('model', match.value, true);
      }
      case 'effort': {
        if (!arg) return say(`  effort: ${style.bold(optionLabel(this.configOptions, 'reasoning_effort'))}  ${style.dim('(off | high | default)')}\n`);
        if (!(arg in EFFORTS)) return say(style.yellow('  /effort off | high | default\n'));
        return this.setOption('reasoning_effort', EFFORTS[arg], true);
      }
      case 'thinking':
        this.renderer.showThinking = arg ? arg === 'on' : !this.renderer.showThinking;
        return say(style.dim(`  thinking ${this.renderer.showThinking ? 'shown' : 'collapsed'}\n`));
      default:
        return say(style.yellow(`  unknown command /${name}; /help lists them\n`));
    }
  }

  async setOption(id, value, announce) {
    const result = await this.runtime.setOption(this.sessionId, id, value);
    this.configOptions = result?.configOptions ?? this.configOptions;
    if (announce) process.stdout.write(style.dim(`  ${id === 'model' ? 'model' : 'effort'} → ${optionLabel(this.configOptions, id)}\n\n`));
  }

  askPermission(params, reply) {
    const options = params.options ?? [];
    const title = params.toolCall?.title ?? 'a tool';
    const reject = () => reply(options.find((o) => o.kind === 'reject_once')?.optionId ?? null);
    const choose = (answer) => {
      const index = answer.trim() === '' ? 0 : Number(answer.trim()) - 1;
      reply(options[index]?.optionId ?? null);
    };
    // `-p` has no one to ask: refuse, so a one-shot run never writes past the sandbox unattended.
    if (!this.rl) return reject();
    process.stdout.write(`\n${style.yellow('?')} ${style.bold(`Allow ${title}?`)}\n`);
    options.forEach((o, i) => process.stdout.write(`  ${style.bold(String(i + 1))}. ${o.name}\n`));
    // A line typed ahead of the prompt answers it; closed input can no longer answer, so it refuses.
    if (this.queue.length > 0) {
      const answer = this.queue.shift();
      process.stdout.write(style.dim(`  choice: ${answer.trim() || '1'}\n`));
      return choose(answer);
    }
    if (this.stdinClosed) return reject();
    this.rl.question(style.yellow(`  choose 1-${options.length} (Enter = ${options[0]?.name ?? 'cancel'}): `), choose);
  }

  async shutdown() {
    this.closing = true;
    await this.runtime.stop();
  }

  async exit() {
    if (this.closing) return;
    this.rl?.close();
    process.stdout.write(style.dim(`\nresume with: plexar-harness --resume ${this.sessionId}\n`));
    await this.shutdown();
    process.exit(0);
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  let text = '';
  for await (const chunk of process.stdin) text += chunk;
  return text.trim();
}

try {
  const args = parseCli();
  if (args.help) process.stdout.write(HELP);
  else if (args.version) process.stdout.write(`${VERSION}\n`);
  else await new App(args).run();
} catch (error) {
  process.stderr.write(style.red(`plexar-harness: ${error.message}\n`));
  process.exit(1);
}
