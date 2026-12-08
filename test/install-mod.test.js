import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE, bounceTarget, herdrHome, install, isMain, layoutNames, mirror, parseStatus, planFiles, strayEntries } from '../tools/install-mod.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'install-mod-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function put(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

const MOD_FILES = {
  'main.js': 'main',
  'mod.json': '{}',
  'lib/a.js': 'a',
  'ui/kit.js': 'k',
  'helpers/awk/x.awk': 'x',
  'test/fixtures/big.json': 'big',
  'test/a.test.js': 't',
  '.DS_Store': 'junk',
  'lib/.DS_Store': 'junk',
};

function modIn(t) {
  const root = scratch(t);
  const src = join(root, 'src');
  put(src, MOD_FILES);
  return { root, src, home: join(root, 'home') };
}

const SHIPPED = ['helpers/awk/x.awk', 'lib/a.js', 'main.js', 'mod.json', 'ui/kit.js'];

function fakeHerdr(replies = {}) {
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    const reply = replies[args[0]] ?? {};
    return typeof reply === 'function' ? reply(args) : { status: 0, stdout: '', stderr: '', ...reply };
  };
  return { run, calls };
}

const statusOf = (layout) => ({ stdout: JSON.stringify({ layout, errors: [] }) });
const switches = (calls) => calls.filter((c) => c[1] === 'do').map((c) => JSON.parse(c[3]).name);

test('the plan ships runtime files only: no test folder, no .DS_Store, no symlinks', (t) => {
  const { root, src } = modIn(t);
  put(root, { 'outside/secret.txt': 's' });
  symlinkSync(join(root, 'outside'), join(src, 'lib', 'linked-dir'));
  symlinkSync(join(root, 'outside', 'secret.txt'), join(src, 'linked-file'));
  assert.deepEqual(planFiles(src), SHIPPED);
});

test('the bounce goes through main and back, or through another layout when main is active', () => {
  assert.deepEqual(bounceTarget({ layout: 'patchbay' }, ['main', 'patchbay']), { away: 'main', back: 'patchbay' });
  assert.deepEqual(bounceTarget({ layout: 'main' }, ['main', 'patchbay', 'win98']), { away: 'patchbay', back: 'main' });
  assert.equal(bounceTarget({ layout: 'main' }, ['main']), null);
  assert.equal(bounceTarget({}, ['main']), null);
  assert.equal(bounceTarget(null, ['main']), null);
});

test('status counts only when herdr-app answers with JSON', () => {
  assert.deepEqual(parseStatus({ status: 0, stdout: '{"layout":"x"}' }), { layout: 'x' });
  assert.equal(parseStatus({ status: 1, stdout: '{"layout":"x"}' }), null);
  assert.equal(parseStatus({ status: 0, stdout: 'no window' }), null);
  assert.equal(parseStatus({ error: new Error('ENOENT') }), null);
});

test('the home is HERDR_APP_HOME, else ~/.config/herdr-app', () => {
  assert.equal(herdrHome({ HERDR_APP_HOME: '/h' }, '/u'), '/h');
  assert.equal(herdrHome({}, '/u'), join('/u', '.config', 'herdr-app'));
});

test('layouts are the json files in the home layouts folder', (t) => {
  const home = scratch(t);
  assert.deepEqual(layoutNames(home), []);
  put(home, { 'layouts/win98.json': '{}', 'layouts/main.json': '{}', 'layouts/win98.svg': '' });
  assert.deepEqual(layoutNames(home), ['main', 'win98']);
});

test('mirroring copies real files and removes what the source no longer has', (t) => {
  const { src, home } = modIn(t);
  const target = join(home, 'mods', 'usage-limits');
  put(target, { 'old.js': 'gone', 'lib/a.js': 'stale', 'test/x.json': 'old', 'gone/b.js': 'b', 'jsconfig.json': 'herdr', 'ui/gpui-kit.d.ts': 'herdr' });
  const { copied, removed } = mirror(src, target);
  assert.equal(copied, SHIPPED.length);
  assert.deepEqual(removed, ['gone', 'old.js', 'test']);
  assert.equal(readFileSync(join(target, 'lib', 'a.js'), 'utf8'), 'a');
  assert.ok(lstatSync(join(target, 'main.js')).isFile());
  assert.ok(existsSync(join(target, 'jsconfig.json')) && existsSync(join(target, 'ui', 'gpui-kit.d.ts')));
  assert.ok(!existsSync(join(target, '.DS_Store')));
});

test('a symlink in the target is removed without touching what it points to', (t) => {
  const { root, src, home } = modIn(t);
  put(root, { 'elsewhere/keep.txt': 'k' });
  const target = join(home, 'mods', 'usage-limits');
  mkdirSync(target, { recursive: true });
  symlinkSync(join(root, 'elsewhere'), join(target, 'link'));
  assert.deepEqual(strayEntries(target, planFiles(src)), ['link']);
  mirror(src, target);
  assert.ok(!existsSync(join(target, 'link')));
  assert.equal(readFileSync(join(root, 'elsewhere', 'keep.txt'), 'utf8'), 'k');
});

test('an installed mod that is a symlink becomes a real copy, and the linked folder is left alone', (t) => {
  const { root, src, home } = modIn(t);
  put(root, { 'dev/test/keep.json': 'k' });
  mkdirSync(join(home, 'mods'), { recursive: true });
  const target = join(home, 'mods', 'usage-limits');
  symlinkSync(join(root, 'dev'), target);
  mirror(src, target);
  assert.ok(lstatSync(target).isDirectory());
  assert.equal(readFileSync(join(root, 'dev', 'test', 'keep.json'), 'utf8'), 'k');
});

test('a target linked back to the source is refused before anything is removed', (t) => {
  const { src, home } = modIn(t);
  mkdirSync(join(home, 'mods'), { recursive: true });
  assert.throws(() => mirror(src, src), /overlap/);
  assert.ok(existsSync(join(src, 'test', 'a.test.js')));
});

test('install copies, checks, then bounces the active layout away and back', (t) => {
  const { src, home } = modIn(t);
  const herdr = fakeHerdr({ check: { stdout: 'check passed: x' }, status: statusOf('patchbay') });
  const lines = [];
  assert.equal(install({ src, home, run: herdr.run, log: (l) => lines.push(l) }), 0);
  const target = join(home, 'mods', 'usage-limits');
  assert.deepEqual(herdr.calls.slice(0, 2), [['herdr-app', 'check', target], ['herdr-app', 'status']]);
  assert.deepEqual(switches(herdr.calls), ['main', 'patchbay']);
  assert.match(lines.at(-1), /patchbay -> main -> patchbay/);
});

test('a failed check exits non-zero and switches no layout', (t) => {
  const { src, home } = modIn(t);
  const herdr = fakeHerdr({ check: { status: 1, stderr: 'bad mod' }, status: statusOf('patchbay') });
  const lines = [];
  assert.equal(install({ src, home, run: herdr.run, log: (l) => lines.push(l) }), 1);
  assert.deepEqual(switches(herdr.calls), []);
  assert.match(lines.join('\n'), /bad mod/);
});

test('with no Herdr window the copy stays and the exit is 0', (t) => {
  const { src, home } = modIn(t);
  const herdr = fakeHerdr({ status: { status: 1, stderr: 'no window' } });
  const lines = [];
  assert.equal(install({ src, home, run: herdr.run, log: (l) => lines.push(l) }), 0);
  assert.deepEqual(switches(herdr.calls), []);
  assert.match(lines.at(-1), /no Herdr window/);
  assert.ok(existsSync(join(home, 'mods', 'usage-limits', 'main.js')));
});

test('without herdr-app on PATH the copy is made and the next steps are printed', (t) => {
  const { src, home } = modIn(t);
  const enoent = Object.assign(new Error('spawn herdr-app ENOENT'), { code: 'ENOENT' });
  const herdr = fakeHerdr({ check: () => ({ error: enoent }) });
  const lines = [];
  assert.equal(install({ src, home, run: herdr.run, log: (l) => lines.push(l) }), 0);
  assert.equal(herdr.calls.length, 1);
  assert.match(lines.at(-1), /not on PATH/);
});

test('active main with no other layout skips the bounce; a failed switch exits non-zero', (t) => {
  const { src, home } = modIn(t);
  const lone = fakeHerdr({ status: statusOf('main') });
  const lines = [];
  assert.equal(install({ src, home, run: lone.run, log: (l) => lines.push(l) }), 0);
  assert.deepEqual(switches(lone.calls), []);
  assert.match(lines.at(-1), /no other layout/);
  const broken = fakeHerdr({ status: statusOf('patchbay'), do: { status: 2, stderr: 'unknown layout' } });
  assert.equal(install({ src, home, run: broken.run, log: (l) => lines.push(l) }), 1);
  assert.match(lines.at(-1), /unknown layout/);
});

test('runs as a script only when started as one, on any Node: by path, through a symlink, never on import or from a REPL', (t) => {
  const url = new URL('../tools/install-mod.mjs', import.meta.url);
  const script = fileURLToPath(url);
  const linked = join(scratch(t), 'install.mjs');
  symlinkSync(script, linked);
  assert.equal(isMain(url.href, script), true);
  assert.equal(isMain(url.href, linked), true);
  assert.equal(isMain(url.href, fileURLToPath(import.meta.url)), false);
  assert.equal(isMain(url.href, join(dirname(linked), 'missing.mjs')), false);
  for (const none of [undefined, '']) assert.equal(isMain(url.href, none), false);
  assert.equal(existsSync(join(SOURCE, 'main.js')), true);
});
