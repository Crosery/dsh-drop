# Harness compatibility

> **English** · [中文](harness-compatibility.zh.md) · [Index](README.md)

The development pin is the **0.3.0-rc.4** package train with Cordis 4.2.1 — npm `latest`. `engines.dsh: ">=0.0.1-rc.0 <0.5.0-0"` and aligned `@deepseek-ai/dsh*` peer ranges admit **0.0.1-rc.1 through 0.4.x** (`0.1.x`, `0.2.x`, `0.3.x`, and `0.4.0-alpha.1`) on the Web, and the desktop `stable` feed (**0.3.0-rc.5**, released 2026-12-23). CI installs the packed plugin with `dsh plugin add` and runs it — activated, its routes exercised, its browser half served and running in headless Chrome (`client-boot` + `client-drop`) — and typechecks, bundle-checks, and tests the tree against each train's own packages. `0.0.1-rc.1` and `rc.2` are admitted too, but nobody can install `@deepseek-ai/dsh` at those versions (see [What CI cannot cover](#what-ci-cannot-cover)). The per-version results are under [Per-version evidence](#per-version-evidence).

## The compatibility gate (`engines.dsh` + peers)

From `0.2.2` / `0.3.0`, `evaluatePluginCompatibility` in `@deepseek-ai/dsh-app-boot` evaluates `engines.dsh` alone with `{ includePrerelease: true }`. On `0.1.7`–`0.2.1`, the same function checks every `@deepseek-ai/dsh*` peer with `{ includePrerelease: true }`. This plugin declares:

```jsonc
{
  "engines": { "dsh": ">=0.0.1-rc.0 <0.5.0-0" },
  "peerDependencies": {
    "@deepseek-ai/dsh-*": ">=0.0.1-rc.0 <0.5.0-0 || >=0.3.0-0 <0.5.0-0 || >=0.4.0-0 <0.5.0-0"
  }
}
```

That admits every verified train from `0.0.1-rc.1` through `0.4.x` under `dsh`'s prerelease-inclusive check, passes strict npm/pnpm peer resolution on the pinned `0.3.0-rc.4` train (and `0.3.0-rc.5` / `0.4.0-alpha.1`), and refuses `0.0.0`, `0.0.1-alpha.1`, and unverified `0.5.x+` trains under both rules. `scripts/check-invariants.mjs` asserts all of these boundaries automatically. Keep official runtime service packages as peers and mirror their exact tested versions in `devDependencies`. No local `link:`, `file:` or `workspace:` dependencies belong in a release checkout.

No peer is optional (`peerDependenciesMeta`). `dsh-home-paths` is the only peer some train lacks — 0.0.1-rc.1 and rc.2, whose own `@deepseek-ai/dsh` cannot be installed — and the Host imports it by value, so an optional mark would claim a Host that runs without it. It would not change admission either: 0.1.7's `evaluatePluginCompatibility` (`@deepseek-ai/dsh-app-boot` 0.1.7-rc.2, `lib/index.js:286`) range-checks every `@deepseek-ai/dsh*` peer and never reads `peerDependenciesMeta`, and `dsh-plugin-manager` has no handling of it either — do not add one to make a train pass. `dsh-client-ui-renderer`, absent before 0.1.0-rc.8, is not a peer at all — a devDependency for types and a `dsh.client.inject` edge.

## CI cells

`scripts/harness-target.mjs` resolves each cell to one exact `@deepseek-ai/dsh` version; `.github/workflows/harness-compat.yml` runs it.

| Cell | Version | Runs | Gates |
| --- | --- | --- | --- |
| `pinned` | the devDependency pin (`0.3.0-rc.4`), installed from the lockfile | every PR, every release | PR merge, release |
| `floor` | `0.1.1-rc.2`, the train the owner runs every day | every PR, every release | PR merge, release |
| `desktop` | the version both desktop `stable` update feeds ship (`stable-mac.yml` and `stable.yml`, required to agree) — provided npm has `@deepseek-ai/dsh` at that version, which is the Web app the desktop boots | every PR (informational), daily, weekly | release |
| `latest`, `next`, `alpha` | the npm dist-tags of `@deepseek-ai/dsh` | daily, weekly | — |
| `0.1.7-rc.2`, `0.2.2-rc.5` | representative earlier trains | weekly | — |
| `sweep` | every published `@deepseek-ai/dsh` version from the lowest the peer ranges admit (`0.0.1-rc.1`), read from npm at run time | manual dispatch, release | release (all four stages, the smoke on the asset itself) |
| `desktop-bytes` | the desktop zip itself from `stable-mac.yml`, on macOS (locating `primary-runtime/dependencies/pnpm/bin/pnpm.mjs`, falling back to legacy `runtime/pnpm/bin/pnpm.mjs`) | daily, weekly, a release | release |

Each cell runs four stages:

- **types**: the Host, client and test programs against that train's declarations, and `check-dist.mjs --bundle-only --train <version>` — the client bundle may require only the specifiers that train's own shell answers (the module table in `@deepseek-ai/dsh-web-frontend` at that version: 0.0.1-rc.5 to 0.1.0-rc.7 serve ten, with `dsh-client-web-react`, `-ui-attachment` and `-schema-form`; 0.1.0-rc.8 and 0.1.1 seven; none of them `dsh-client-store`), and every harness module member it reads must be exported by a package installed at that very version; a pin the train never published cannot vouch for it;
- **tests**: the suite against that train's packages;
- **admission**: every harness peer admits the version under both semver rules;
- **smoke**: `scripts/smoke-boot.mjs` — pack the checkout, install `@deepseek-ai/dsh` at the exact version into a throwaway `DSH_HOME` under the OS temp directory, add the tarball with `dsh plugin add` (no exemption), boot `dsh --profile web`, and require: no "skipping profile bundle" and no "did not activate" line naming the plugin; the three routes mounted, answering 401 without the login cookie where the harness has `connection.requestRejection` (from 0.1.2), open to anonymous callers before it, and working with it — a real stage lands in the home and resolves; the plugin in `__DSH_BOOT__`; the served bundle evaluating against the shell's own module table; and every seed member it reads present in the train's installed packages. Then the page runs in headless Google Chrome (playwright-core, an exact devDependency; `channel: 'chrome'`, which the ubuntu-latest and macos-latest runner images preinstall, or `--browser` / `CHROME_PATH`), with a profile inside the run:
  - **client-boot**: the index, with the login cookie where the harness has one, settles into the app within 90 s — "Failed to load plugins", or the boot page still up, fails (from 0.1.0-rc.8 a missing renderer leaves the splash up with no error) — the plugin's module was served to the page (0.1.7 serves modules in combo scripts, `/plugins/??a/client.js,b/client.js`, parsed), and in a 3 s quiet window no page error, console error or failed request is the plugin's: a stack frame in a combo counts only inside this module's lines of it; the rest is noted, not held against the plugin;
  - **client-drop**: first-run notices are put away ("继续" on the testing notice, "Configure later" on the API-key prompt), a train with no default workspace (before 0.1.7) gets the run's own home from the in-page directory picker, which opens a session there, a text file is dropped on the composer through the DevTools protocol (`Input.dispatchDragEvent`, as the OS delivers it), and a settled card for it must appear in the plugin's rail with no "open a session first" notice. `dsh web` runs with `HOME` inside the run — 0.1.7 creates its default workspace under `~/Documents` on first page load — and `SSH_CONNECTION` set, which makes the picker the in-page one. A failing browser stage leaves a screenshot in the cell's artifact.

  `dsh web` gets `--no-open` only where its `--help` lists it (0.0.1-rc.5 to 0.1.0-rc.7 never open a browser and refuse the flag). A `dsh.client.inject` target the graph lacks — `dsh-client-ui-renderer` before 0.1.0-rc.8 — is reported, not failed: those edges are informational graph metadata, and the stages after it show whether the plugin loads. Sweep rows smoke **every** version (`smoke: all`, the default for the weekly run, a dispatch and the release gate); `heads` — the newest build of each tuple and whatever the named cells resolve to — and `none` remain for a dispatch. Matrix jobs run in parallel, so a sweep takes about as long as its slowest cell.

`desktop-bytes` downloads the mac-arm64 zip the feed names, requires its sha512 to match the feed, requires the bundled `desktop-runtime.json` and `@deepseek-ai/dsh` to be the feed's version, and runs the same smoke with the app's Electron binary as Node (`ELECTRON_RUN_AS_NODE=1`) against `Contents/Resources/app.asar/dsh`, with the app's bundled pnpm on PATH. The app's window, its preload bridge (`__DSH_HOST_PATHS__`) and native drag-and-drop are outside CI.

A train whose `@deepseek-ai/dsh` does not install on its own, or that is not yet on npm, is **incomplete**: the cell is neutral and neither opens nor closes an issue, and its step summary quotes npm's answer — though its admission stage still runs: admission needs no install, and a version the ranges refuse is drift even before npm has all of it. Only npm's own answers about the packages make a train incomplete: E404 or ETARGET for a package or version, or ERESOLVE for a graph, confirmed by a bare install of `@deepseek-ai/dsh` at that version failing the same way. A train whose harness installs but that never published a package this plugin needs fails: the ranges admit it, so it is drift. A registry that does not answer, answers with an error or times out fails the cell instead, and `pinned` and `floor` are never incomplete. On a schedule or a dispatch a failing cell opens, or comments on, the `upstream-drift` issue "Harness compatibility broken against @<cell>", and a cell whose every stage passes comments on that issue and closes it. Every failure reaches that verdict: each step has its own timeout and the job's is their sum plus margin, so a hung step fails as itself; a stage cut off while the run goes on counts as failed (only a run someone cancelled reports nothing); and a failed step outside the stages — checkout, Node, `npm ci`, the cache, the artifact upload — fails the cell as `job`. What still gets past a verdict — a checkout that failed before the verdict script existed, a verdict that failed, a job that ran out of time, a plan that never produced cells — the `unreported` job files from the run's own job list, skipping any job whose issue already names the run; a plan that works again closes "Harness compatibility run could not plan its cells". Nothing in CI widens a range or publishes.

How a train is installed, in both the cells and the sweep (`scripts/harness-lib.mjs`):

- **devDependencies (types, tests).** Every `@deepseek-ai/dsh-*` devDependency the train published moves to that exact version. One it never published keeps this repository's pin — `@deepseek-ai/dsh-client-store` before 0.1.2, whose declarations those trains do not import, and `@deepseek-ai/dsh-client-ui-renderer` before 0.1.0-rc.8, which the client half runs without — unless the plugin cannot work without it (`dsh-client-ui-conversation`, `-slots` or a peer, all published on every train that installs): then the train is incomplete when `@deepseek-ai/dsh` itself does not install there (0.0.1-rc.1 and rc.2, which also lack `dsh-home-paths`) and failing otherwise. `@deepseek-ai/dsh-client-runtime`, which declares the slot registry up to 0.1.1 and stopped publishing after, is added at the train's version. Cordis follows what the train's `@deepseek-ai/dsh` ships, pinned at the exact version that range installs. Every other devDependency — TypeScript, `@types/*`, esbuild, semver — is pinned at its package-lock.json version, because the repointed copy installs without the lockfile and a compiler or type package released overnight must not turn a train red. Peers are installed; a peer graph that hits ERESOLVE (0.1.0-rc.2 – rc.7, 0.1.1-rc.1 and the 0.1.5 line) is reinstalled in legacy peer mode with every harness peer of the pinned packages pinned at the train's version.
- **The harness (smoke).** `@deepseek-ai/dsh@<version>` is installed as released: `--before` one second after that version's own `@deepseek-ai/dsh` went out (the newest version installs as of today), because the cordis family floats under every train — a fresh 0.1.1-rc.2 install today stops at boot with "user patch-layer watching requires the Cordis HMR service", with or without any plugin — and because `@deepseek-ai/dsh` lists its packages with caret ranges that accept the next prerelease of the same tuple, whose packages go out minutes before its own `@deepseek-ai/dsh`. The cutoff used to be the next harness's publication, which gave every version but the newest of each tuple the next train's packages: 0.1.6-alpha.1 got 0.1.6-alpha.2's `dsh-app-boot` and could not start, 0.1.1-rc.1 could not be installed, and 0.1.0-rc.7 served 0.1.0-rc.8's shell. A package of the train that went out after the cutoff — 0.1.5-rc.3's `dsh-client-ui-sidebar-documentpreview`, seven hours late, or 0.0.1-rc.5's `dsh-shell`, 96 s late and its first version (npm then answers ENOVERSIONS rather than ETARGET) — is refused by npm and moves the cutoff later, in legacy peer mode too; the installed tree must then hold no package at a later harness version, or the stage fails. When npm does not settle the peer graph within 120 s (0.1.1-rc.2 under npm 11 takes about ten minutes of CPU), it is installed in legacy peer mode and every required peer it leaves unmet is added at its declared range. Any other command the smoke runs is killed after 10 minutes, and any request to the booted server after 30 s, failing the stage rather than hanging it.

## Per-version evidence

### Multi-version 0.1.x–0.4.x verification (2026-12-25)

Produced on 2026-12-25 (macOS arm64, Node 26.7.0) after adopting `engines.dsh: ">=0.0.1-rc.0 <0.5.0-0"`, pinning `devDependencies` to `0.3.0-rc.4` (`@deepseek-ai/cordis` `4.2.1`, React 19 types), adapting `DropRail` to `0.3.0+` eager image draft uploads and non-retryable Host-refused `reason` / `uploadFailureText`, supporting `0.3.0+` modular Web shells (`dsh-web-frontend` + `dsh-client-ui-react` `provides`) and `webserver/authorize` route authentication detection, switching desktop feeds to `stable` and `primary-runtime` pnpm, and raising `smoke-boot.mjs` cutoff retries to 24.

`node scripts/sweep-trains.mjs --jobs 2 0.1.0-rc.2 0.1.1-rc.2 0.1.7-rc.2 0.2.0-rc.1 0.2.1-rc.2 0.2.2-rc.5 0.3.0-rc.4 0.3.0-rc.5 0.4.0-alpha.1` plus strict 11-stage `node scripts/smoke-boot.mjs --dsh <version>` (no exemption, headless Chrome `client-boot` + CDP `client-drop`):

| Train | Peers admit | Install | Types + Bundle | Tests | Boot smoke, strict (11 stages) |
| --- | --- | --- | --- | --- | --- |
| `0.1.0-rc.2` | yes | ok (legacy peers) | pass (10-spec shell) | 375/375 | pass (39 entries, pre-0.1.2 open routes, Chrome `client-boot` + `client-drop` via `DockRail`) |
| `0.1.1-rc.2` — floor | yes | ok | pass (7-spec shell) | 375/375 | pass (43 entries, pre-0.1.2 open routes, Chrome `client-boot` + `client-drop`) |
| `0.1.7-rc.2` | yes | ok | pass (9-spec shell) | 375/375 | covered by historical record below |
| `0.2.0-rc.1`, `0.2.1-rc.2` | yes | ok | pass | 375/375 | covered by `0.2.2-rc.5` below |
| `0.2.2-rc.5` | yes | ok | pass (11-spec shell) | 375/375 | pass (76 entries, 401 auth gate, Chrome `client-boot` + `client-drop`) |
| **`0.3.0-rc.4`** — pinned, npm `latest` | yes | ok | pass (8-spec modular shell) | 375/375 | pass (98 entries, `webserver/authorize` 401 gate, Chrome `client-boot` + `client-drop`) |
| **`0.3.0-rc.5`** — npm `next`, desktop `stable` | yes | ok | pass (8-spec modular shell) | 375/375 | pass (98 entries, `webserver/authorize` 401 gate, Chrome `client-boot` + `client-drop`) |
| **`0.4.0-alpha.1`** — npm `alpha` | yes | ok (legacy peers) | pass (8-spec modular shell) | 375/375 | pass (98 entries, `webserver/authorize` 401 gate, Chrome `client-boot` + `client-drop`) |

### Key 0.3.0–0.4.0-alpha.1 changes

1. **Modular Web shell & React 19.** `dsh-web-frontend` now seeds only `@deepseek-ai/cordis`, `zod`, and `@deepseek-ai/dsh-client-store` via `Object.values({...})`, while `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, and `@tanstack/react-virtual` are provided by `immediately: true` module `@deepseek-ai/dsh-client-ui-react`. Because `lib/client.js` requires only `react`, `react/jsx-runtime`, and `react-dom`, it runs unchanged on both React 18 (`0.1.x`–`0.2.x`) and React 19 (`0.3.x`–`0.4.x`). `smoke-lib.mjs`, `harness-lib.mjs`, and `smoke-boot.mjs` read both legacy and modular shells.
2. **Host route authentication moved to `dsh-host-webserver`.** `0.3.0` replaced `connection.requestRejection(req)` with `webserver/authorize` defaulting every registered route to `auth: 'required'`. Because `dsh-drop`'s three routes omit `auth`, anonymous callers are refused with `401` by the harness automatically while `hostAdmission(ctx)` still gates `0.1.2`–`0.2.x` via `requestRejection` and refuses with `503` if the `connection` service is absent.
3. **Attachment upload lifecycle (`DraftFileUpload.reason` + eager image uploads).** Ordinary-session image drafts now upload eagerly alongside file drafts (`uploads[id]`), and Host-refused uploads carry `reason?: string` (terminal, non-retryable) with localized `uploadFailureText?(reason)`. `DropRail` / `upload-state.ts` track eager image uploads in `uploadsPending`, hide the retry control when `reason` is set, and surface `uploadFailureText(reason)` in the failure tooltip.
4. **Desktop distribution layout.** Desktop `stable` feeds (`stable-mac.yml`, `stable.yml`) replaced `nightly` as the user channel, and bundled pnpm moved to `Contents/Resources/runtime/primary-runtime/dependencies/pnpm/bin/pnpm.mjs` (the `desktop-bytes` job checks the new path first and falls back to `runtime/pnpm/bin/pnpm.mjs`).

### Historical 0.0.1–0.1.7 sweep (2026-09-26)

Produced on 2026-09-26 on commit b1932a2 — the v0.2.0 plugin source with these CI rules — by `node scripts/sweep-trains.mjs --jobs 3` (every row: the repointed tree installed, the three typechecks, the bundle against that version's own shell table and packages, and the 338 tests) and a strict `node scripts/smoke-boot.mjs --dsh <version>` on every installable version (no exemption, the harness as released), plus `--harness-dir` on the desktop app's own `app.asar`. Every row is admitted by every harness peer under both semver rules.

| Train | Install (repointed tree) | Types | Bundle (shell table), tests | Boot smoke, strict |
| --- | --- | --- | --- | --- |
| 0.0.1-rc.1, rc.2 | incomplete upstream: `@deepseek-ai/dsh` does not install (below) | — | — | — (no harness to boot) |
| 0.0.1-rc.5 | ok; keeps the `dsh-client-store` and `dsh-client-ui-renderer` pins, adds `dsh-client-runtime` | **fail**: 6 errors in the client program (below) | pass (10); 338/338 | pass; routes open to anonymous callers; the renderer inject target is reported absent |
| 0.1.0-rc.2, rc.3, rc.6, rc.7 | ok (legacy peers); the same pins | **fail**: the same 6 | pass (10); 338/338 | pass; open; renderer absent |
| 0.1.0-rc.8 | ok; keeps the `dsh-client-store` pin | pass | pass (7); 338/338 | pass; open |
| 0.1.1-rc.1 | ok (legacy peers); keeps the pin | pass | pass (7); 338/338 | pass; open |
| **0.1.1-rc.2** — floor | ok; keeps the pin | pass | pass (7); 338/338 | pass; open |
| 0.1.2-alpha.2, alpha.3, alpha.4, alpha.5, rc.1 | ok | pass | pass (8); 338/338 | pass; anonymous callers get 401 |
| 0.1.3-alpha.2 | ok | pass | pass (8); 338/338 | pass; 401 |
| 0.1.5-alpha.1, alpha.2, rc.1, rc.2, rc.3 (npm `latest`) | ok (legacy peers) | pass | pass (9); 338/338 | pass; 401 |
| 0.1.6-alpha.1, alpha.2 | ok | pass | pass (9); 338/338 | pass; 401 |
| 0.1.7-alpha.1, alpha.2 (npm `alpha`), rc.1 | ok | pass | pass (9); 338/338 | pass; 401 |
| **0.1.7-rc.2** — pinned, npm `next`, desktop app | ok | pass; build, `check`, `check:dist` | pass (9); 338/338 | pass on npm and on the desktop app's runtime (Electron Node 24.18.1, bundled pnpm 11.7.0); 401 |

**Do not use v0.2.0 on 0.0.1-rc.5 – 0.1.0-rc.7 as released.** It installs, activates, answers on its routes and is served there — every vm-level stage passes — but those composers have no attachment seat, and its document-level capture listeners still take every drop and paste: each file dropped on the composer, images included, is swallowed with "Open a session before dropping files" and the composer's own image drop never runs (seen live on 0.1.0-rc.6). 0.2.1 gives those composers a rail of their own. `client-drop` is the stage that catches it.

The six type errors on 0.0.1-rc.5 and 0.1.0-rc.2 – rc.7 are the same on each: those trains' slot map has no `conversation.input.attachments` (`src/client/DropRail.tsx:228`, `src/client/rail-entry.ts:91` twice), their seat props carry no `useInput` / `inputActions` (`DropRail.tsx:461` twice), and the `inject` factory's `sessionId` goes untyped (`rail-entry.ts:105`). They are compile-time only — the built bundle is the same on every train and boots on each — but the weekly sweep and the release gate fail these five rows until the client half compiles against their declarations.

At the v0.2.0 release, files and folders were also dropped end to end on 0.1.7-rc.2, on an isolated Web instance run by the desktop app's runtime with the desktop path bridge simulated.

The released v0.1.3 tarball, smoked the same way on the desktop app's runtime, fails at install ("installation rejected … incompatible with dsh 0.1.7-rc.2"); with `--accept-risk` it installs and then fails `host-routes` (no authentication, no batch route) and `client-exports` (`IconCloseOutline16`, `IconPlayOutline16`, `IconChevronLeftOutline14`, `IconChevronRightOutline14` are not exported by 0.1.7-rc.2's primitives).

## What CI cannot cover

| What | Why, with the evidence |
| --- | --- |
| 0.0.1-rc.1, rc.2 | Nobody can install `@deepseek-ai/dsh` at these versions. `npm install @deepseek-ai/dsh@0.0.1-rc.1` answers `E404 … '@deepseek-ai/dsh-agent-tool-mode@^0.0.1-rc.1' could not be found`; 13 of its `@deepseek-ai` dependencies were never published (`dsh-pty`, `dsh-paths`, `dsh-pty-local`, `dsh-tool-tasks`, `dsh-environment`, `dsh-skill-local`, `dsh-tasks-local`, `dsh-goal-session`, `dsh-compact-basic`, `dsh-agent-tool-mode`, `dsh-workspace-context`, `dsh-workflow-workerthread`, `dsh-compact-tool-result-prune`), and 14 of rc.2's (the same plus `dsh-tool-schedule`). Neither version has `dsh-home-paths`, which the Host imports, or `dsh-web-frontend`, the shell. CI reports both as incomplete upstream and quotes that E404; admission still runs on them, and admits them. |
| The composer on 0.0.1-rc.5 – 0.1.0-rc.7 | These trains have no `conversation.input.attachments` seat — the input bar owns the drop listener and attachment strip itself — and no `dsh-client-ui-renderer`. The smoke shows the plugin installing, activating, answering on its routes, and its bundle served and evaluated there; no CI stage drives a composer, so what a drop does in these trains' input bar is not checked by CI. |
| The desktop app's window | The Electron renderer, the preload bridge (`__DSH_HOST_PATHS__`) and native drag-and-drop need the GUI; `desktop-bytes` runs the smoke on the app's runtime, not its window. |

## What the 0.1.7 train changed

1. **The peer gate.** See above: without a range admitting 0.1.7 the plugin is refused at install and skipped at boot, on the Web and in the desktop app alike.
2. **No "current session".** `sessions.list.getSnapshot()` became `{ids, byId, phase, projectionsBySession}`; the selection is private. Each rail takes its session from the slot's `inject(sessionId)` factory and registers itself, per mount (the subagent sidebar mounts a second composer). Gestures are routed to the rail whose composer card contains the target.
3. **Icons renamed.** `IconCloseOutline16` and the other size-suffixed primitives became `…Regular` / `…Medium` / bare names; a missing export is `undefined` and React throws on the first card. The rail now draws inline SVG and its bundle requires nothing from the primitives module (`check` enforces it).
4. **Composer.** From 0.1.2 the composer is a Lexical `contenteditable`, not a `<textarea>`, so an Enter guard keyed on the textarea never fired and messages left without their staged files. 0.1.7 adds `inputActions.captureInsertion()` / `insertText(text, span)`; the send guard appends the mentions through it (the scoped `slash/input-insert-text` event on 0.1.2–0.1.6) and lets the composer's own handler submit. The same class names differ between the Web bundle and the desktop app (`uV2eYG_primary` / `QJwAZG_primary`), so the Send and Stop controls are identified by structure.
5. **Seat props.** `attachments` is a union of `image` and `file` drafts, with `uploads`, `onRetryFile`, `canAcceptDrop` and `dropLimits` beside it (most since 0.1.3). The rail renders all of them and honours `canAcceptDrop`.
6. **Desktop paths.** The desktop preload publishes `globalThis.__DSH_HOST_PATHS__.pathFor(file)`; it has no declaration file, so it is feature-detected.
7. **Route authentication.** `connection.requestRejection(req)` lets a raw Web route use the harness's own authentication — it has existed since 0.1.2-alpha.2, and the boot smoke sees anonymous callers refused on every train from 0.1.2 on; all three routes (stage, resolve and the folder batch route) call it when it exists, and answer 503 while no `connection` service is up (it is provided asynchronously, and restarts on a config edit). Client requests are document-relative, because the desktop page is `dsh-app://app/` and its forwarder strips `Origin` and `Sec-Fetch-Site`.
8. **Settings.** `ctx.settings` is `SettingsForms`: `installSection` and `register` are gone, forms are built from the exported `Config` for the profile entry (`drop`) and only for fields marked volatile, and the one-time `settings.yaml` import maps sections to entry ids — `crosery-drop` is not migrated.
9. **Reference chips.** `data-decoration="chip"` and `data-ref-chip` exist only on the textarea trains; the reference-fit stylesheet is installed only when a rail finds a textarea composer.

## What the 0.1.2 train changed

Two upstream moves broke a plugin that imported one train's surface statically. Both are handled by reading the running harness instead of a package name.

1. **Settings mount moved.** `installSettingsSection(ctx, ns, schema, entry, hooks)` — a package export in 0.1.1 — became `ctx.settings.installSection(owner, ns, schema, entry, hooks)`, and `settingsNamespace()` was deleted with it. `src/index.ts` exports `mountSettingsSection` for exactly this: it drives `installSection` when the service has it, falls back to the older `register` API when it does not, and otherwise leaves the composition entry as the source. A static import of the removed export is fatal rather than degrading: ESM resolves named exports before any code runs, so the whole host entry fails to load on 0.1.2 and later.
2. **Client services moved.** `ctx.slots` is declared by `@deepseek-ai/dsh-client-runtime` up to 0.1.1 and by `@deepseek-ai/dsh-client-ui-renderer` from 0.1.2; `ctx.sessions` moved to `@deepseek-ai/dsh-api-session-controller`, and 0.1.1's owner stopped publishing. The client half therefore reads `sessions` by name through `ctx.get` and declares the slice it calls structurally, so neither train's package tree is named in an import.

Smaller changes are absorbed by the same posture: in 0.1.2 `sessionId` stopped arriving as a standard prop (the registration's `inject` factory now supplies it); in 0.1.3-alpha.2 draft attachments grew a file member with no `previewUrl` (`DropRail` renders an identity row for it) and the seat's owner verbs became `onAddFiles` / `onRemoveAttachment` (the rail calls whichever name pair arrives).

## Type resolution depends on `@deepseek-ai/dsh-client-store`

From the 0.1.2 train, `@deepseek-ai/dsh-client-ui-slots` re-exports `SnapshotSelectorHook`, `PropsStore`, `StoreDecl`, `BoundActions` and `HandleOf` from the separate `@deepseek-ai/dsh-client-store` package instead of its own `store.ts`. That package is not published on the 0.1.1 trains, and nothing used to pull it in.

Without it installed the import inside ui-slots resolves to `any`, `skipLibCheck` hides the failure, and every selector hook silently loses its parameter type — `useInput((state) => ...)` and the synthesized `useAttached` both report `TS7006: Parameter implicitly has an 'any' type` while the rest of the build looks healthy. It is a devDependency pinned at the development train; the 0.1.0 and 0.1.1 trains simply do not import it.

## Dist is committed

`lib/` is committed and `.gitignore` keeps it that way. The git install channel is what a marketplace falls back to when a repository has no npm package, and pnpm refuses to run a git-hosted package's build scripts unless the user pre-approves them in their profile's `allowBuilds` — so a repository that builds on install is a repository many users cannot install at all. `npm run check:dist` rebuilds into a scratch directory and refuses a committed dist that disagrees with `src/`; CI runs it on both Node majors and the release before it packs, each time before anything rebuilds `lib/` in place, and both fail an `npm run build` that changes the committed tree.

The daily and weekly cells find upstream drift; fixing it still needs a human. Read the public declarations of the new version, run `node scripts/smoke-boot.mjs --dsh <version> --accept-risk` (a diagnostic run that grants an exact-version exemption first, to tell "range too narrow" from "code broken"), update all affected DSH pins together if the pin moves, regenerate package-lock.json, run the sweep, build, check the dist, and exercise the actual composer — Web and desktop. Widen `engines.dsh` and `peerDependencies` only after the sweep row and that smoke pass, and update `SUPPORTED_TRAINS` in `scripts/check-invariants.mjs` and the table above together.

Reference: package.json, package-lock.json, scripts/harness-lib.mjs, scripts/harness-target.mjs, scripts/smoke-boot.mjs, scripts/check-invariants.mjs, scripts/check-dist.mjs, .github/workflows/harness-compat.yml, and the installed public `dsh-client-ui-conversation` / `dsh-client-ui-slots` / `dsh-settings` declarations.
