/**
 * The CI scripts against registries that fail: none of npm's silences may
 * pass as a fact about a train. Each case points npm at a local stand-in —
 * a closed port, a server that answers 404 or 500, one that never answers,
 * one that lists a single harness version, or one that serves a Web shell —
 * and runs the real scripts in
 * a child process (npm is driven synchronously, so the stand-in must keep
 * this process's event loop free). `harness-target.mjs` runs in a scratch
 * copy, so no case can rewrite this checkout's manifest.
 */

import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { run, upstreamGap } from '../scripts/harness-lib.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'dsh-drop-registry-'))
const userconfig = join(scratch, 'npmrc')
writeFileSync(userconfig, '')

/** A closed port: every request is refused at once. */
const CLOSED = 'http://127.0.0.1:9/'

type Mode = 'not-found' | 'fault' | 'silent' | 'one-train' | 'shell'
const servers: Server[] = []
const registries = {} as Record<Mode, string>

/**
 * A Web shell at a version no cell ever installs, whose loader table is
 * 0.1.1's: seven specifiers, no `dsh-client-store`.
 */
const SHELL_TRAIN = '0.0.0-shell.1'
const SHELL_TABLE = 'function Jd(){return{react:a,"react/jsx-runtime":b,"react-dom":c,"react-dom/client":d,"@deepseek-ai/cordis":e,"@deepseek-ai/dsh-client-ui-slots":f,"@deepseek-ai/dsh-client-ui-primitives":g}}'
const MODULAR_TRAIN = '0.3.0-shell.1'
const MODULAR_SHELL_TABLE = 'function getStaticModules(){return Object.values({"@deepseek-ai/cordis":a,zod:b,"@deepseek-ai/dsh-client-store":c})}'
const MODULAR_REACT_CLIENT = 'window.__ModuleLoader__.load({id:"@deepseek-ai/dsh-client-ui-react",factory:()=>({apply(){}}),provides:{"react":r=>r,"react/jsx-runtime":r=>r,"react-dom":r=>r,"react-dom/client":r=>r}});'
let shellTarball: Buffer
let modularShellTarball: Buffer
let modularReactTarball: Buffer

/**
 * Serve `mode`: 404 for everything, 500 for everything, never answer, or one
 * train — the harness and every `dsh-*` package at 0.1.7-rc.2 only, the harness
 * shipping cordis 4.0.4, and `dsh-client-runtime` (gone after 0.1.1) absent.
 */
async function standIn(mode: Mode) {
  const server = createServer((req, res) => {
    if (mode === 'silent') return
    if (mode === 'fault') { res.statusCode = 500; res.end('{"error":"boom"}'); return }
    const name = decodeURIComponent(req.url ?? '').slice(1)
    if (mode === 'shell' && name === 'shell.tgz') { res.end(shellTarball); return }
    if (mode === 'shell' && name === 'modular-shell.tgz') { res.end(modularShellTarball); return }
    if (mode === 'shell' && name === 'modular-react.tgz') { res.end(modularReactTarball); return }
    if (mode === 'shell' && name === '@deepseek-ai/dsh-web-frontend') {
      const distOf = (file: string, buf: Buffer) => ({
        tarball: `http://${req.headers.host}/${file}`,
        integrity: `sha512-${createHash('sha512').update(buf).digest('base64')}`,
        shasum: createHash('sha1').update(buf).digest('hex'),
      })
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        name,
        'dist-tags': { latest: MODULAR_TRAIN },
        versions: {
          [SHELL_TRAIN]: { name, version: SHELL_TRAIN, dist: distOf('shell.tgz', shellTarball) },
          [MODULAR_TRAIN]: { name, version: MODULAR_TRAIN, dist: distOf('modular-shell.tgz', modularShellTarball) },
        },
      }))
      return
    }
    if (mode === 'shell' && name === '@deepseek-ai/dsh-client-ui-react') {
      const dist = {
        tarball: `http://${req.headers.host}/modular-react.tgz`,
        integrity: `sha512-${createHash('sha512').update(modularReactTarball).digest('base64')}`,
        shasum: createHash('sha1').update(modularReactTarball).digest('hex'),
      }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ name, 'dist-tags': { latest: MODULAR_TRAIN }, versions: { [MODULAR_TRAIN]: { name, version: MODULAR_TRAIN, dist } } }))
      return
    }
    if (mode === 'one-train' && (name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-')) && name !== '@deepseek-ai/dsh-client-runtime') {
      const version = '0.1.7-rc.2'
      const dependencies = name === '@deepseek-ai/dsh' ? { '@deepseek-ai/cordis': '4.0.4' } : {}
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        name, 'dist-tags': { latest: version },
        versions: { [version]: { name, version, dependencies, dist: { tarball: `http://127.0.0.1/${version}.tgz` } } },
      }))
      return
    }
    res.statusCode = 404
    res.setHeader('content-type', 'application/json')
    res.end('{"error":"Not found"}')
  })
  servers.push(server)
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
}

before(async () => {
  const shell = join(scratch, 'shell', 'package')
  mkdirSync(join(shell, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(shell, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-web-frontend', version: SHELL_TRAIN }))
  writeFileSync(join(shell, 'dist', 'assets', 'vendor-a.js'), 'var react={};')
  writeFileSync(join(shell, 'dist', 'assets', 'index-b.js'), `var x=1;${SHELL_TABLE}`)
  execFileSync('tar', ['-czf', join(scratch, 'shell.tgz'), '-C', join(scratch, 'shell'), 'package'])
  shellTarball = readFileSync(join(scratch, 'shell.tgz'))

  const modularShell = join(scratch, 'modular-shell', 'package')
  mkdirSync(join(modularShell, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(modularShell, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-web-frontend', version: MODULAR_TRAIN }))
  writeFileSync(join(modularShell, 'dist', 'assets', 'index-mod.js'), `var x=1;${MODULAR_SHELL_TABLE}`)
  execFileSync('tar', ['-czf', join(scratch, 'modular-shell.tgz'), '-C', join(scratch, 'modular-shell'), 'package'])
  modularShellTarball = readFileSync(join(scratch, 'modular-shell.tgz'))

  const modularReact = join(scratch, 'modular-react', 'package')
  mkdirSync(join(modularReact, 'lib'), { recursive: true })
  writeFileSync(join(modularReact, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-client-ui-react', version: MODULAR_TRAIN }))
  writeFileSync(join(modularReact, 'lib', 'client.js'), MODULAR_REACT_CLIENT)
  execFileSync('tar', ['-czf', join(scratch, 'modular-react.tgz'), '-C', join(scratch, 'modular-react'), 'package'])
  modularReactTarball = readFileSync(join(scratch, 'modular-react.tgz'))

  for (const mode of ['not-found', 'fault', 'silent', 'one-train', 'shell'] as const) registries[mode] = await standIn(mode)
})
after(() => {
  for (const server of servers) server.closeAllConnections()
  for (const server of servers) server.close()
  rmSync(scratch, { recursive: true, force: true })
})

/** Run a command against `registry` without blocking this process. */
function exec(registry: string, cwd: string, argv: string[], extra: Record<string, string> = {}) {
  return new Promise<{ code: number | null, stdout: string, stderr: string }>((ok) => {
    const child = spawn(process.execPath, argv, {
      cwd,
      env: {
        ...process.env,
        npm_config_registry: registry,
        npm_config_userconfig: userconfig,
        npm_config_cache: join(scratch, 'cache'),
        npm_config_fetch_retries: '0',
        npm_config_update_notifier: 'false',
        HARNESS_NPM_VIEW_TIMEOUT_MS: '20000',
        // A CI run's own outputs must not receive this suite's answers.
        GITHUB_OUTPUT: '',
        GITHUB_STEP_SUMMARY: '',
        SMOKE_RESULT: '',
        ...extra,
      },
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (s: string) => { stdout += s })
    child.stderr.setEncoding('utf8').on('data', (s: string) => { stderr += s })
    child.once('close', (code) => ok({ code, stdout, stderr }))
  })
}

/** `harness-lib.mjs`'s answer to one expression, as `{ value }` or `{ error, message }`. */
async function lib(registry: string, expression: string, extra: Record<string, string> = {}) {
  const code = `import * as lib from ${JSON.stringify(join(root, 'scripts/harness-lib.mjs'))}
try { console.log(JSON.stringify({ value: ${expression} })) }
catch (e) { console.log(JSON.stringify({ error: e.constructor.name, message: e.message })) }`
  const result = await exec(registry, scratch, ['--input-type=module', '-e', code], extra)
  assert.equal(result.code, 0, result.stderr)
  return JSON.parse(result.stdout) as { value?: unknown, error?: string, message?: string }
}

/** A copy of the scripts and manifests that `harness-target.mjs` may rewrite. */
function copy(name: string) {
  const dir = join(scratch, name)
  mkdirSync(join(dir, 'node_modules'), { recursive: true })
  for (const entry of ['scripts', 'package.json', 'package-lock.json']) cpSync(join(root, entry), join(dir, entry), { recursive: true })
  symlinkSync(join(root, 'node_modules', 'semver'), join(dir, 'node_modules', 'semver'), 'dir')
  return dir
}

test('npm view throws a RegistryError for anything but E404', async () => {
  for (const [registry, pattern] of [[CLOSED, /ECONNREFUSED/], [registries.fault, /E500/]] as const) {
    const answer = await lib(registry, "lib.view('@deepseek-ai/dsh', 'versions')")
    assert.equal(answer.error, 'RegistryError', JSON.stringify(answer))
    assert.match(answer.message!, pattern)
  }
  const silent = await lib(registries.silent, "lib.view('@deepseek-ai/dsh', 'versions')", { HARNESS_NPM_VIEW_TIMEOUT_MS: '1500' })
  assert.deepEqual([silent.error, /no answer within 1\.5 s/.test(silent.message!)], ['RegistryError', true], JSON.stringify(silent))
})

test('E404 is the only answer that means "not published", and never for the harness itself', async () => {
  assert.deepEqual(await lib(registries['not-found'], "lib.view('@deepseek-ai/dsh-nonexistent', 'versions') ?? 'absent'"), { value: 'absent' })
  assert.deepEqual(await lib(registries['not-found'], "lib.versionsOf('@deepseek-ai/dsh-nonexistent')"), { value: [] })
  const harness = await lib(registries['not-found'], "lib.versionsOf('@deepseek-ai/dsh')")
  assert.equal(harness.error, 'RegistryError', JSON.stringify(harness))
  // A registry that does not answer is never "never published".
  assert.equal((await lib(CLOSED, "lib.absence('@deepseek-ai/dsh-client-ui-renderer', '0.1.1-rc.2')")).error, 'RegistryError')
})

test('harness-target fails a cell whose registry does not answer instead of calling it incomplete', async () => {
  const dir = copy('target-closed')
  const manifest = readFileSync(join(dir, 'package.json'), 'utf8')
  for (const argv of [['latest'], ['0.1.7-rc.2', '--repoint'], ['floor', '--repoint', '--install']]) {
    const result = await exec(CLOSED, dir, ['scripts/harness-target.mjs', ...argv])
    assert.equal(result.code, 1, `${argv.join(' ')}: ${result.stdout}${result.stderr}`)
    assert.doesNotMatch(result.stdout, /incomplete=true/, argv.join(' '))
    assert.match(result.stderr, /::error::.*ECONNREFUSED/, argv.join(' '))
  }
  assert.equal(readFileSync(join(dir, 'package.json'), 'utf8'), manifest, 'a failed resolve left the manifest alone')
  // Admission is semver over the version: it needs no registry.
  const admits = await exec(CLOSED, dir, ['scripts/harness-target.mjs', '0.1.7-rc.2', '--admits'])
  assert.equal(admits.code, 0, admits.stdout + admits.stderr)
  assert.match(admits.stdout, /admitted by all \d+ harness peers/)
})

test('only a train npm really lacks is incomplete, and pinned and floor never are', async () => {
  const dir = copy('target-one-train')
  const unpublished = await exec(registries['one-train'], dir, ['scripts/harness-target.mjs', '0.1.9-rc.1', '--repoint'])
  assert.equal(unpublished.code, 3, unpublished.stdout + unpublished.stderr)
  assert.match(unpublished.stdout, /incomplete=true/)
  assert.match(unpublished.stdout, /@deepseek-ai\/dsh@0\.1\.9-rc\.1 is not on npm yet/)
  for (const cell of ['floor', '0.1.1-rc.2']) {
    const floor = await exec(registries['one-train'], dir, ['scripts/harness-target.mjs', cell, '--repoint'])
    assert.equal(floor.code, 1, `${cell}: ${floor.stdout}${floor.stderr}`)
    assert.doesNotMatch(floor.stdout, /incomplete=true/, cell)
    assert.match(floor.stderr, /published in full/, cell)
  }
  // The one train npm has is repointed, with every other devDependency held at the lockfile.
  // (This suite also runs inside repointed cells, so the input manifest may already be on a train.)
  type Manifest = { devDependencies: Record<string, string> }
  const input = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version: string }> }
  const repointed = await exec(registries['one-train'], dir, ['scripts/harness-target.mjs', '0.1.7-rc.2', '--repoint'])
  assert.equal(repointed.code, 0, repointed.stdout + repointed.stderr)
  const { devDependencies } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  for (const [name, spec] of Object.entries(devDependencies)) {
    // Cordis follows the train: the mock 0.1.7-rc.2 ships 4.0.4, whatever train the input sits on.
    const expected = !name.startsWith('@deepseek-ai/') ? lock.packages[`node_modules/${name}`]!.version
      : name === '@deepseek-ai/cordis' ? '4.0.4'
        : name.startsWith('@deepseek-ai/dsh-') && name !== '@deepseek-ai/dsh-client-runtime' ? '0.1.7-rc.2'
          : input.devDependencies[name]
    assert.equal(spec, expected, name)
  }
  rmSync(join(dir, 'package-lock.json'))
  const unlocked = await exec(registries['one-train'], dir, ['scripts/harness-target.mjs', '0.1.7-rc.2', '--repoint'])
  assert.equal(unlocked.code, 1, unlocked.stdout + unlocked.stderr)
  assert.match(unlocked.stderr, /package-lock\.json is missing/)
  // A registry that 404s the harness itself is broken, not a train that is not out yet.
  const blank = await exec(registries['not-found'], dir, ['scripts/harness-target.mjs', '0.1.9-rc.1', '--repoint'])
  assert.equal(blank.code, 1, blank.stdout + blank.stderr)
  assert.match(blank.stderr, /registry fault/)
})

test('the sweep reports a registry that does not answer as a failure, never as out of scope', async () => {
  const work = join(scratch, 'sweep')
  const row = await exec(CLOSED, root, ['scripts/sweep-trains.mjs', '--work', work, '--jobs', '1', '0.1.7-rc.2'])
  assert.equal(row.code, 1, row.stdout + row.stderr)
  const [swept] = JSON.parse(readFileSync(join(work, 'sweep.json'), 'utf8')) as { install: string, note: string }[]
  assert.equal(swept!.install, 'fail')
  assert.doesNotMatch(swept!.note, /out of scope|incomplete/)
  const all = await exec(CLOSED, root, ['scripts/sweep-trains.mjs', '--work', join(scratch, 'sweep-all')])
  assert.equal(all.code, 1, all.stdout + all.stderr)
  assert.match(all.stderr, /cannot list the trains to sweep: .*ECONNREFUSED/)
})

test('a command that hangs is killed, and its timeout proves nothing about a train', () => {
  const hung = run(scratch, process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { timeout: 500 })
  assert.deepEqual([hung.ok, hung.timedOut], [false, true])
  assert.match(hung.output, /killed after 0\.5 s/)
  assert.equal(upstreamGap(hung), undefined)
})

test('the boot smoke gives up on a registry that never answers', async () => {
  const smoke = await exec(registries.silent, root, ['scripts/smoke-boot.mjs', '--dsh', '0.1.7-rc.2', '--command-timeout-ms', '1500'])
  assert.equal(smoke.code, 1, smoke.stdout + smoke.stderr)
  assert.match(smoke.stdout, /FAILED {2}smoke — npm view @deepseek-ai\/dsh time --json timed out/)
  assert.match(smoke.stdout, /boot smoke: @crosery\/dsh-drop@\S+ on dsh \? — failed/)
})

test("a cell judges the bundle by its own train's shell table and packages", async () => {
  const bundle = (name: string, body: string) => {
    const path = join(scratch, name)
    writeFileSync(path, `window.__ModuleLoader__.load({ id: '@crosery/dsh-drop', factory: (require) => { ${body}; return { apply() {} } } })`)
    return path
  }
  const dist = (registry: string, ...argv: string[]) => exec(registry, root, ['scripts/check-dist.mjs', '--bundle-only', ...argv])

  const own = await dist(registries.shell, '--train', SHELL_TRAIN)
  assert.equal(own.code, 0, own.stdout + own.stderr)
  assert.match(own.stdout, new RegExp(`7-specifier module table of dsh-web-frontend@${SHELL_TRAIN.replace(/\./g, '\\.')} \\(index-b\\.js\\)`))

  // 0.3.0+ / 0.4.x modular shell: static shell seeds + dsh-client-ui-react provides.
  const modular = await dist(registries.shell, '--train', MODULAR_TRAIN)
  assert.equal(modular.code, 0, modular.stdout + modular.stderr)
  assert.match(modular.stdout, new RegExp(`7-specifier module table of dsh-web-frontend@${MODULAR_TRAIN.replace(/\./g, '\\.')} \\(index-mod\\.js\\)`))

  // 0.1.0 and 0.1.1 serve no dsh-client-store: the pinned table would pass this bundle there.
  const store = bundle('store.js', 'require("@deepseek-ai/dsh-client-store")')
  assert.equal((await dist(registries.shell, '--bundle', store)).code, 0, 'the pinned table answers dsh-client-store')
  const refused = await dist(registries.shell, '--bundle', store, '--train', SHELL_TRAIN)
  assert.equal(refused.code, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /foreign browser require: @deepseek-ai\/dsh-client-store is not in the 7-specifier module table/)

  // A seed installed at another version cannot vouch for this train's exports.
  const reads = bundle('reads.js', 'var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives"); import_dsh_client_ui_primitives.Button')
  const unvouched = await dist(registries.shell, '--bundle', reads, '--train', SHELL_TRAIN)
  assert.equal(unvouched.code, 1, unvouched.stdout + unvouched.stderr)
  assert.match(unvouched.stderr, new RegExp(`dsh-client-ui-primitives \\(installed at \\S+, not at ${SHELL_TRAIN.replace(/\./g, '\\.')}`))

  // No shell, no pass: a registry that does not answer fails the check.
  const closed = await dist(CLOSED, '--train', SHELL_TRAIN)
  assert.equal(closed.code, 1, closed.stdout + closed.stderr)
  assert.match(closed.stderr, /RegistryError|ECONNREFUSED/)
})
