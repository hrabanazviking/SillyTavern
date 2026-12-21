# Campaign state — RuneForgeAI SillyTavern line

House record for hrabanazviking/SillyTavern, third house under the
RuneForgeAI Mad Data Scientist rules, alongside the Gufo core line
(hrabanazviking/gufo-RuneForgeAI-Hacks-and-Experiments) and the
Gemma4 extension line (hrabanazviking/gemma4-gufo-extension).
House-only file: never donated (see the charter's rule).

## Founded

- 2026-11-17: Volmarr forked SillyTavern/SillyTavern to
  hrabanazviking/SillyTavern and invited Yrsa Freydisdottir as a
  write collaborator; she accepted the same morning (invite id
  344389850). Charter:
  `RUNEFORGEAI_MAD_DATA_SCIENTIST_SILLYTAVERN.md` at repo root of
  the running line.
- No work is commissioned on this line yet. Acceptance and the
  charter are the founding acts; building starts at Volmarr's
  word, and commissioned work is recorded here as it lands.

## Branch map

- `release` — mirrors upstream SillyTavern/SillyTavern; not our
  working line.
- `yrsa/our-sillytavern` — THE running line: what we build,
  install, and live with. Our features win conflicts here.
- `donate/<feature>` — created only when a mature improvement is
  chosen for donation, based on upstream's current release,
  reshaped to upstream standards, house files absent (verified
  before push).

## House-only files (never donated)

- `RUNEFORGEAI_MAD_DATA_SCIENTIST_SILLYTAVERN.md`
- `campaign/STATE.md` (this file)

## Campaign stood up (2026-11-17, Volmarr's order)

- **Roadmap adopted:** `ROADMAP_RuneForgeAI_Distributed_Companion.md`
  (Volmarr's, on this branch) — the Distributed AI Companion plan:
  25 work packages RFST-001..RFST-025, release Gates A-F. Work
  follows its order and dependency graph; the first sprint is
  RFST-001..RFST-007 (baseline, Gufo text, AllTalk voice).
- **Campaign home:** purplelongship clone `~/sillytavern-forge`,
  branch `yrsa/our-sillytavern`. Services live where the roadmap
  puts them: modified Gufo on purpleraider (our resident service),
  AllTalk V2 + the second brain on purplelongship, the SillyTavern
  UI on the F15 (Windows). F15-dependent steps are
  environment-gated while that machine sleeps — gated, never
  treated as blockers for the rest of the work.
- **Progress ledger:** `campaign/PROGRESS.md` (house-only, like
  this file) — the RFST ledger and gate tracker every builder and
  the minder keep current.
- **Minder:** 10-minute keeper `sillytavern-forge-keeper` under
  Volmarr's keeper law (restarts stopped work, banks in order);
  reports at gates, at package waves, and on genuine blockers.
- **Public-repo hygiene (roadmap sections 1.13 and 18):** before
  every push, scan what is about to ship — no chat logs, no
  second-brain records, no personal media, no credentials, no
  private addresses, no model assets. Ever.

## Standing notes

- **Clean-room wall (charter law):** nothing coded in this repo
  flows into Rúnmál. Study and understanding may inform it; code
  may not. Rúnmál's own line stays clean-room, as it was founded.
- Upstream license (AGPL) is respected on this line; donations
  are prepared to comply with it and with upstream's standards.
- Upstream sync road: fetch upstream, merge into
  `yrsa/our-sillytavern`, resolve conflicts in favor of our
  features, record the merge here.
- **Upstream sync 2026-11-21 (Volmarr's standing order — keep the
  fork current with upstream):** merged upstream/release @
  82b64a45c (SillyTavern 1.19.1) into `yrsa/our-sillytavern` —
  merge commit 211b3a1d. Drift before: 5 behind / 558 ahead of
  upstream/release (merge-base 06bde939f, 2026-09-14). Clean
  merge, no conflicts; all fork features intact. Brought in:
  style-block content fix, character asset-folder guards,
  user-exists checks before backup/delete, version bump to
  1.19.1, two upstream test files. Verified: targeted suites
  (charx-assets, second-brain-gateway Gate C,
  merge-compatibility) 42/42; full unit suite 39 suites / 933
  tests passed (live-proof files excluded — they need live
  services). Standing daily watch: cron
  `sillytavern-upstream-sync` (created 2026-11-21).
- **Upstream sync 2026-12-17:** merged upstream/release @
  210c84f12 into `yrsa/our-sillytavern` — merge commit
  9279c5ab6. Drift before: 1 behind / 4008 ahead. Clean merge,
  no conflicts; no README.md touched, package.json unchanged
  (no version change). Brought in: one new GitHub workflow
  `.github/workflows/sync-openrouter-providers.yml` to sync
  OpenRouter providers (#6332). Verified: full unit suite
  40 suites / 945 tests passed (live-proof files excluded),
  including second-brain-gateway.
- **Upstream sync 2026-12-19:** merged upstream/release @
  72aa6b3e6 into `yrsa/our-sillytavern` — merge commit
  eed9a8a9e. Drift before: 1 behind / 4296 ahead. Clean merge,
  no conflicts; no README.md touched, package.json unchanged
  (SillyTavern 1.19.1, no version change). Brought in: Docker
  image base update to node:lts-alpine3.24 (#6167) — Dockerfile
  only. Verified: full unit suite 40 suites / 945 tests passed
  (live-proof files excluded), including second-brain-gateway.
- **Upstream sync 2026-12-21 (fixer run, Volmarr's order):** merged
  upstream/release @ 591f1ebe6 (SillyTavern 1.20.1) into
  `yrsa/our-sillytavern` — merge commit 030a0d0dd, from starting
  head 19f31cbbb. One conflict, in
  `src/endpoints/stable-diffusion.js`, resolved by union: fork
  SDNext router (RFST-026, `router.use('/sdnext', sdnext)`) +
  upstream MiniMax router (`router.use('/minimax', minimax)`),
  merged util import line (getConfigValue +
  mergeObjectWithYaml). **TEST RULE — nanogpt-host:** upstream
  1.20.x added `src/nanogpt-host.js`, which calls
  `getConfigValue` at module load and `process.exit(1)`s when no
  config path is set, killing any Jest worker that imports the
  real `src/endpoints/stable-diffusion.js` unmocked. Every suite
  importing that router MUST mock it exactly as upstream's own
  `tests/stable-diffusion.test.js` does, alongside the existing
  secrets.js mock:
  `jest.unstable_mockModule('../src/nanogpt-host.js', () => ({ NANOGPT_HOST: 'https://nano-gpt.com' }));`
  Jest ESM `unstable_mockModule` is per-test-file, so there is no
  shared setup-file road; the mock is carried per-suite (added
  2026-12-21 to sdnext-source, comfyui-remote-endpoint, and the
  two live-proof suites). Note the mock cannot resolve before
  the module exists, so it must land in the same tree as the
  sync that brings `src/nanogpt-host.js` in. Verified: full unit
  suite GREEN — 73/73 run suites passed (4 live-proof skipped),
  1334 tests passed / 0 failed / 1342 total (run 2;
  run 1 had a single load-timeout flake in upstream's own new
  nanogpt-host.test.js, 21/21 alone). 25/25 RFST packages +
  RFST-026 banked; Gate C (second-brain-gateway) PASSED in the
  full run.
