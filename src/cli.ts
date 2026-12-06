#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { lint, VERSION } from './core/analyze.js';
import { isSeriesPath, loadDiffInput, loadInput, loadSeriesInput, looksLikeJsonArray } from './core/loader.js';
import { listRules } from './core/registry.js';
import { renderBadge, renderJson, renderMarkdown, renderTerminal } from './report/index.js';
import { findPrice, suggestModels } from './cost/prices.js';
import type { LintInput, LintOptions, Severity } from './core/types.js';

interface CliConfig {
  model?: string;
  callsPerDay?: number;
  minScore?: number;
  failOn?: 'error' | 'warn' | 'info' | 'none';
  rules?: Record<string, 'off' | Severity>;
  locale?: 'en' | 'zh';
}

type OutputMode = 'terminal' | 'json' | 'markdown';

interface Args {
  target?: string;
  diffA?: string;
  diffB?: string;
  stdin: boolean;
  output: OutputMode;
  badgePath?: string;
  minScore?: number;
  failOn?: CliConfig['failOn'];
  model?: string;
  callsPerDay?: number;
  configPath?: string;
  color: boolean;
  locale: 'en' | 'zh';
  help: boolean;
  version: boolean;
  listRules: boolean;
  errors: string[];
}

const HELP = `
cache-lint v${VERSION} — find what silently kills your prompt cache.

USAGE
  cache-lint <path>              lint an agent snapshot (.json), a request log (.jsonl) or a directory
  cache-lint --diff a.json b.json   measure how much of the prefix survives between two requests
  cache-lint --stdin             read a system prompt from stdin
  cat prompt.txt | cache-lint -  same as --stdin

OPTIONS
  --json                 machine-readable output
  --markdown             GitHub-flavoured Markdown (paste into a PR)
  --badge <file.svg>     write an SVG badge
  --min-score <n>        exit 1 when the score is below n
  --fail-on <level>      exit 1 when a finding at least this severe exists: error|warn|info|none
  --model <id>           price model from the AI Ping catalogue (default: DeepSeek-V4-Flash)
  --calls <n>            requests per day, used for the cost estimate (default: 1000)
  --config <file>        JSON config (default: ./cache-lint.config.json when present)
  --locale <zh|en>       report language (default: zh)
  --no-color             disable ANSI colours
  --list-rules           print every rule and exit
  -h, --help             this help
  -v, --version          print the version

EXIT CODES
  0  clean (or below threshold)
  1  policy violation (--min-score / --fail-on)
  2  usage or IO error

EXAMPLES
  npx cache-lint ./agent.json
  npx cache-lint ./src --markdown > report.md
  npx cache-lint --diff before.json after.json --badge badge.svg
`;

export function main(argv: string[]): number {
  const parsed = parseArgs(argv);
  if (parsed.errors.length > 0) {
    for (const message of parsed.errors) process.stderr.write(`error: ${message}\n`);
    process.stderr.write('run `cache-lint --help` for usage\n');
    return 2;
  }
  if (parsed.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (parsed.version) {
    process.stdout.write(`cache-lint ${VERSION}\n`);
    return 0;
  }
  if (parsed.listRules) {
    for (const rule of listRules().sort((a, b) => a.id.localeCompare(b.id))) {
      process.stdout.write(`${rule.id.padEnd(28)} ${rule.defaultSeverity.padEnd(6)} ${rule.title}\n`);
    }
    return 0;
  }

  const config = loadConfig(parsed.configPath);
  const failOn = parsed.failOn ?? config.failOn ?? 'none';
  const minScore = parsed.minScore ?? config.minScore;

  let input: LintInput;
  try {
    if (parsed.diffA && parsed.diffB) {
      input = loadDiffInput(resolve(parsed.diffA), resolve(parsed.diffB));
    } else if (parsed.stdin || parsed.target === '-') {
      const text = readFileSync(0, 'utf8');
      if (text.trim().length === 0) {
        process.stderr.write('error: empty input on stdin.\n');
        return 2;
      }
      input = {
        target: '<stdin>',
        subjects: [{ id: 'system', kind: 'system', text }],
        snapshot: { system: text },
      };
    } else if (parsed.target && (isSeriesPath(parsed.target) || looksLikeJsonArray(parsed.target))) {
      input = loadSeriesInput(parsed.target);
    } else if (parsed.target) {
      input = loadInput(parsed.target);
    } else {
      process.stderr.write('error: no input. Try `cache-lint ./agent.json` or `cache-lint --help`.\n');
      return 2;
    }
  } catch (error) {
    process.stderr.write(`error: ${(error as Error).message}\n`);
    if (parsed.model && suggestModels(parsed.model).length === 0) {
      process.stderr.write(`hint: unknown model "${parsed.model}". Try one of: ${suggestModels('deepseek').join(', ')}\n`);
    }
    return 2;
  }

  // Precedence: CLI flag > snapshot field > config file > tool default.
  const options: LintOptions = {
    locale: parsed.locale,
    rules: config.rules ?? {},
  };
  const model = parsed.model ?? input.snapshot?.model ?? config.model;
  if (model) options.model = model;
  const calls = parsed.callsPerDay ?? input.snapshot?.callsPerDay ?? config.callsPerDay;
  if (calls !== undefined) options.callsPerDay = calls;

  const requested = parsed.model ?? input.snapshot?.model;
  if (requested && findPrice(requested).id.toLowerCase() !== requested.toLowerCase()) {
    process.stderr.write(
      `warning: model "${requested}" is not in the price table; using "${findPrice(requested).id}".\n`,
    );
  }

  const result = lint(input, options);

  if (parsed.output === 'json') {
    process.stdout.write(renderJson(result) + '\n');
  } else if (parsed.output === 'markdown') {
    process.stdout.write(renderMarkdown(result));
  } else {
    process.stdout.write(renderTerminal(result, { color: parsed.color, locale: parsed.locale }));
  }

  if (parsed.badgePath) {
    writeFileSync(parsed.badgePath, renderBadge(result) + '\n');
    process.stderr.write(`badge written to ${parsed.badgePath}\n`);
  }

  let exitCode = 0;
  if (minScore !== undefined && result.score < minScore) exitCode = 1;
  if (failOn && failOn !== 'none') {
    const rank: Record<Severity, number> = { info: 0, warn: 1, error: 2 };
    const threshold = rank[failOn];
    if (result.findings.some((f) => rank[f.severity] >= threshold)) exitCode = 1;
  }
  return exitCode;
}

function loadConfig(path?: string): CliConfig {
  const candidate = path ? resolve(path) : resolve(process.cwd(), 'cache-lint.config.json');
  if (!existsSync(candidate)) return {};
  try {
    return JSON.parse(readFileSync(candidate, 'utf8')) as CliConfig;
  } catch (error) {
    process.stderr.write(`warning: could not parse config ${candidate}: ${(error as Error).message}\n`);
    return {};
  }
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    stdin: false,
    output: 'terminal',
    // NO_COLOR is the cross-tool convention: https://no-color.org
    color: !process.env.NO_COLOR,
    locale: 'zh',
    help: false,
    version: false,
    listRules: false,
    errors: [],
  };
  const need = (flag: string, index: number): string | undefined => {
    const value = argv[index];
    if (value === undefined || value.startsWith('--')) {
      args.errors.push(`${flag} requires a value`);
      return undefined;
    }
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    switch (arg) {
      case '-h':
      case '--help':
        args.help = true;
        break;
      case '-v':
      case '--version':
        args.version = true;
        break;
      case '--list-rules':
        args.listRules = true;
        break;
      case '--stdin':
        args.stdin = true;
        break;
      case '--json':
        args.output = 'json';
        break;
      case '--markdown':
        args.output = 'markdown';
        break;
      case '--no-color':
        args.color = false;
        break;
      case '--badge':
        args.badgePath = need('--badge', ++i);
        break;
      case '--min-score': {
        const raw = need('--min-score', ++i);
        if (raw !== undefined) {
          const value = Number(raw);
          if (!Number.isFinite(value) || value < 0 || value > 100) {
            args.errors.push(`--min-score expects a number between 0 and 100, got "${raw}"`);
          } else {
            args.minScore = value;
          }
        }
        break;
      }
      case '--fail-on': {
        const raw = need('--fail-on', ++i);
        if (raw !== undefined) {
          if (raw === 'error' || raw === 'warn' || raw === 'info' || raw === 'none') args.failOn = raw;
          else args.errors.push(`--fail-on expects error|warn|info|none, got "${raw}"`);
        }
        break;
      }
      case '--model':
        args.model = need('--model', ++i);
        break;
      case '--calls': {
        const raw = need('--calls', ++i);
        if (raw !== undefined) {
          const value = Number(raw);
          if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
            args.errors.push(`--calls expects a positive integer, got "${raw}"`);
          } else {
            args.callsPerDay = value;
          }
        }
        break;
      }
      case '--config':
        args.configPath = need('--config', ++i);
        break;
      case '--locale': {
        const raw = need('--locale', ++i);
        if (raw !== undefined) {
          if (raw === 'en' || raw === 'zh') args.locale = raw;
          else args.errors.push(`--locale expects zh|en, got "${raw}"`);
        }
        break;
      }
      case '--diff': {
        args.diffA = need('--diff', ++i);
        args.diffB = need('--diff', ++i);
        break;
      }
      default:
        if (arg.startsWith('-') && arg !== '-') {
          args.errors.push(`unknown flag ${arg}`);
        } else {
          args.target = arg;
        }
    }
  }
  return args;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('cli.js') || process.argv[1].endsWith('cli.ts'));

if (isDirectRun) {
  const code = main(process.argv.slice(2));
  process.exitCode = code;
}
