import { spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MOD = 'usage-limits';
export const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'mods', MOD);
const CLI = 'herdr-app';
const SWITCH = 'layout.switch';
const AWAY = 'main';
const NOT_SHIPPED_DIRS = new Set(['test']);
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const WRITTEN_BY_HERDR = new Set(['gpui-kit.d.ts', 'herdr.d.ts', 'jsconfig.json']);
const RELOAD_BY_HAND = `switch layouts away and back: ${CLI} do ${SWITCH} '{"name":"${AWAY}"}', then your layout`;

export const herdrHome = (env = process.env, home = homedir()) => env.HERDR_APP_HOME || join(home, '.config', 'herdr-app');

const kindOf = (entry) => {
  if (entry.isDirectory()) return 'dir';
  return entry.isFile() ? 'file' : 'other';
};

function walk(dir, prefix = []) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const item = { parts: [...prefix, entry.name], kind: kindOf(entry) };
    return item.kind === 'dir' ? [item, ...walk(join(dir, entry.name), item.parts)] : [item];
  });
}

const shipped = ({ parts, kind }) => kind === 'file' && !NOT_SHIPPED_DIRS.has(parts[0]) && !parts.some((part) => JUNK.has(part));

export const planFiles = (src) => walk(src).filter(shipped).map((e) => e.parts.join('/')).sort();

function plannedKinds(files) {
  const kinds = new Map();
  for (const path of files) {
    const parts = path.split('/');
    parts.slice(0, -1).forEach((_, i) => kinds.set(parts.slice(0, i + 1).join('/'), 'dir'));
    kinds.set(path, 'file');
  }
  return kinds;
}

const writtenByHerdr = ({ parts, kind }) => kind === 'file' && WRITTEN_BY_HERDR.has(parts.at(-1));

export function strayEntries(target, files) {
  const kinds = plannedKinds(files);
  const stray = walk(target)
    .filter((e) => kinds.get(e.parts.join('/')) !== e.kind && !(writtenByHerdr(e) && !kinds.has(e.parts.join('/'))))
    .map((e) => e.parts.join('/'));
  return stray.filter((path) => !stray.some((other) => path.startsWith(`${other}/`))).sort();
}

const inside = (child, parent) => child === parent || child.startsWith(`${parent}${sep}`);

function prepareTarget(src, target) {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) unlinkSync(target);
  else if (stat && !stat.isDirectory()) throw new Error(`${target} is not a folder`);
  mkdirSync(target, { recursive: true });
  const real = { src: realpathSync(src), target: realpathSync(target) };
  if (inside(real.target, real.src) || inside(real.src, real.target)) {
    throw new Error(`refusing to install: ${target} and ${src} overlap`);
  }
}

export function mirror(src, target) {
  prepareTarget(src, target);
  const files = planFiles(src);
  const removed = strayEntries(target, files);
  const root = `${resolve(target)}${sep}`;
  for (const path of removed) {
    const victim = resolve(target, ...path.split('/'));
    if (!victim.startsWith(root)) throw new Error(`refusing to remove ${victim}`);
    rmSync(victim, { recursive: true, force: true });
  }
  for (const path of files) {
    const to = join(target, ...path.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(src, ...path.split('/')), to);
  }
  return { copied: files.length, removed };
}

export function layoutNames(home) {
  try {
    return readdirSync(join(home, 'layouts')).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -'.json'.length)).sort();
  } catch {
    return [];
  }
}

export function bounceTarget(status, layouts) {
  const active = status?.layout;
  if (typeof active !== 'string' || active === '') return null;
  if (active !== AWAY) return { away: AWAY, back: active };
  const other = layouts.find((name) => name !== AWAY);
  return other ? { away: other, back: active } : null;
}

export function parseStatus(run) {
  if (run.error || run.status !== 0) return null;
  try { return JSON.parse(run.stdout); } catch { return null; }
}

export const runCommand = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });

const missing = (run) => run.error?.code === 'ENOENT';
const output = (run) => `${run.stdout ?? ''}${run.stderr ?? ''}`.trim();
const switchTo = (run, name) => run(CLI, ['do', SWITCH, JSON.stringify({ name })]);

function reload({ run, log, home }) {
  const status = parseStatus(run(CLI, ['status']));
  if (!status) {
    log(`no Herdr window answered: open Herdr, or if it is open, ${RELOAD_BY_HAND}`);
    return 0;
  }
  const bounce = bounceTarget(status, layoutNames(home));
  if (!bounce) {
    log(`layout "${status.layout}" has no other layout to bounce through: ${RELOAD_BY_HAND}`);
    return 0;
  }
  for (const name of [bounce.away, bounce.back]) {
    const step = switchTo(run, name);
    if (step.error || step.status !== 0) {
      log(`switching to layout "${name}" failed: ${output(step) || step.error?.message}`);
      return 1;
    }
  }
  log(`reloaded: layout ${bounce.back} -> ${bounce.away} -> ${bounce.back}`);
  return 0;
}

export function install({ src = SOURCE, home = herdrHome(), run = runCommand, log = console.log } = {}) {
  const target = join(home, 'mods', MOD);
  const { copied, removed } = mirror(src, target);
  log(`copied ${copied} files to ${target}${removed.length ? `, removed ${removed.join(', ')}` : ''}`);
  const check = run(CLI, ['check', target]);
  if (missing(check)) {
    log(`${CLI} is not on PATH: run ${CLI} check ${target}, then ${RELOAD_BY_HAND}`);
    return 0;
  }
  if (check.error || check.status !== 0) {
    log(`${CLI} check failed:\n${output(check) || check.error?.message}`);
    return 1;
  }
  log(output(check).split('\n').find((line) => line.startsWith('check passed')) ?? 'check passed');
  return reload({ run, log, home });
}

export function isMain(url, script) {
  if (!script) return false;
  try {
    return realpathSync(fileURLToPath(url)) === realpathSync(resolve(script));
  } catch {
    return false;
  }
}

if (isMain(import.meta.url, process.argv[1])) process.exitCode = install();
