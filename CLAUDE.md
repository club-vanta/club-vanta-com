# CLAUDE.md - club-vanta.com

Public website of Club Vanta, served at `club-vanta.com`. The site (Astro 6 on Cloudflare Workers) is live since 2026-11-24. Each push to `main` with green CI deploys it.

## Rule: keep the context in this repo

Everything we decide, build, or learn that gives context goes into this file or into `docs/`:

- `docs/contexto.md`: who Club Vanta is, what an alter is, the club's voice, and sources.
- `docs/decisiones.md`: decision log, newest last, with the reason for each decision.
- `docs/reglas-v0.2.md`: the rules document, transcribed from the source PDF.
- `docs/heredado-de-velvet.md`: setup, tooling, CI and practices taken from `../velvet`, and what does not apply.
- `docs/superpowers/specs/2026-11-23-club-vanta-web-design.md`: the approved design.
- `docs/superpowers/plans/2026-11-23-backend-endpoint-publico.md`: plan for the public alters endpoint, executed in `../alter-tracker-backend`. Runs first.
- `docs/superpowers/plans/2026-11-23-sitio.md`: plan for the site and its infra in this repo.
- `docs/superpowers/specs/2026-12-08-registro-sin-mazmo-design.md`: design for `/anotate` (requests from people without mazmo), spanning the backend, Velvet and this repo, built on per-org guests.
- `docs/superpowers/plans/2026-12-10-registro-sin-mazmo.md`: plan for `/anotate` in three parts (backend, Velvet, site), with the API contract between them.
- `docs/superpowers/specs/2026-12-12-telegram-anotate-design.md`: design for the required Telegram username on `/anotate`, across the backend, Velvet and this repo.
- `docs/superpowers/plans/2026-12-12-telegram-anotate.md`: plan for the Telegram username, per repo.

When a conversation settles something, update the matching file in the same turn.

**Keep "Traps and practices" growing without being asked.** In every session, when something costs time that the code does not explain (a test that fails for a non-obvious reason, a tool that behaves unexpectedly, a check the user had to point out, a correction from the user about how to work), add one bullet to "Traps and practices" below, in the matching group, before finishing the task. Write the trap and the fix, not the story. Skip what is already there or already in `docs/decisiones.md`, and update a bullet instead of adding a near duplicate. Commit it with the work it came from, and say in the final report which bullets were added.

## What Club Vanta is

A small, non-profit social club that organizes alters (social meetups in bars) for people on mazmo.net, a Spanish-language BDSM social network. Profile on mazmo: `@ClubVanta`. The same team builds Velvet (`velvet.club-vanta.com`, repo `../velvet`), an internal, open-source staff tool for alters used by several mazmo organizations. Velvet is not public; the site may mention it but must not present it as something visitors can use.

## Hard rules for the site

- **Privacy first.** Never show attendee names, attendee counts tied to people, or photos of attendees. The rules ban doxxing and photos, and there is a discreet attendee list for people who must not be exposed.
- **No em dashes** in copy, code, or docs.
- **Avoid the generic AI look.** See "Design direction" in `docs/decisiones.md`.
- **Use the screen on desktop.** Every page must fill wide screens (1920 and 2560 px), not sit in a reading-width column with the rest empty. Use `Inner` with `wide` and add a layout for `min-width: 1400px` (more columns, titles that grow with `clamp()`), as `/musica`, `/alters` and `/primera-vez` do. Keep long running text at a readable line length (`max-width` in `ch`) inside that wider layout. Check every new page at 1440 and 2560 px before calling it done.
- **All Cloudflare infrastructure is declared in OpenTofu** (`tofu`, not `terraform`) under `infra/`. Never configure anything by hand in the Cloudflare UI. Follow the pattern in `../velvet/infra/`.
- Copy is in Rioplatense Spanish (voseo), in the club's own voice. See `docs/contexto.md`.

## Running it

Everything runs through devenv + direnv (Node 24, OpenTofu, Nix-built Chromium for Playwright). Prefix commands with `direnv exec .` outside an interactive shell. `.envrc.local` holds the Cloudflare token and AWS profile: never print or commit it.

- `npm run dev`: dev server. `npm run build` + `npm run preview`: production build served by workerd.
- `npm run check` (typecheck, prettier, eslint), `npm run test:run` (Vitest), `npm run test:e2e` (builds with `CLOUDFLARE_ENV=e2e`, then Playwright at 1280 and 375 px with axe). Run all four plus `npm run build` before committing.
- `npm run generate:api`: regenerates `src/api/types.ts` from the backend `openapi.json`. Do not edit that file by hand.

## Traps and practices

Learned while building the site. Each one cost time once. Every session adds to this list (see the rule above).

**Testing and checking**

- Running `npx playwright test` directly reuses the last build: run `npm run test:e2e`, or `CLOUDFLARE_ENV=e2e npx astro build` first, or new pages return 404.
- To run the site against a local backend (`../alter-tracker-backend` on :8000, started with `PUBLIC_ALTERS_ORG_SLUG` set to the org whose alters it should list): write an untracked `.dev.vars` with `ALTERS_API_URL=http://127.0.0.1:8000`, `ALTERS_FRESH_SECONDS=0`, an `ALTERS_API_TOKEN` made in Velvet for that org, and the Turnstile test keys with `TURNSTILE_HOSTNAMES=example.com` (copy them from the `e2e` env in `wrangler.jsonc`). `astro dev` reads it over `vars`. Delete the file afterwards: with it, `astro dev` never talks to the real backend.
- To see real data locally after e2e runs: stop the preview server, delete `.wrangler/state/v3/cache`, restart, and load the page with a fresh query string (`?r=1`). Otherwise the local cache, the running preview process, or the browser (pages send `max-age=60`) keeps showing the fake alters.
- The e2e tests share one fake backend and one snapshot cache (`workers: 1`). Scenario `down` falls back to the snapshot an earlier test cached, so it does not give an empty page: to test an empty page, use `empty`.
- A git worktree of this repo has no `.envrc.local` (it is untracked), so `tofu` and `wrangler` there run without credentials. Load the env from the main checkout and `cd` into the worktree: `cd ../club-vanta-com && direnv exec . bash -c 'cd ../<worktree>/infra && tofu plan'`.
- `tofu providers schema -json` needs the S3 backend initialized: after `tofu init -backend=false` it fails with "Backend initialization required". Without credentials, check a new resource with `tofu init -backend=false && tofu validate`, which already rejects unknown or missing attributes.
- The e2e teardown and `npm run preview` leave `workerd` and `astro preview` running. Find them with `pgrep -x workerd` and `pgrep -af "astro preview"`, then kill them by PID before finishing. Never `pkill -f workerd`: `-f` also matches the agent's own shell when its command line mentions workerd, and kills it (exit 144). For the same reason `pgrep -af "astro preview"` lists the agent's own shell too: check each PID with `ps -o pid,ppid,args -p <pids>` and kill only `workerd`, `node .../astro preview` and its `npm exec` parent.
- Unit tests with a mocked `fetchImpl` do not catch this: in the Worker, `deps.fetchImpl(...)` with `fetchImpl: fetch` throws "Illegal invocation" (the call passes `deps` as `this`), and the catch turns it into a quiet failure. Pass a wrapper (`(input, init) => fetch(input, init)`) or destructure it before calling, as `get-alters.ts` does.
- `POST /api/anotate` allows 3 requests a minute per IP, and the limiter keeps counting across tests, projects and `--repeat-each`. Direct POSTs in e2e need `Origin: http://127.0.0.1:4321` (Astro `checkOrigin` answers 403 without it) and a `CF-Connecting-IP` of their own: use `postAnotate` with `testIp(testInfo, n)` from `e2e/helpers.ts`, or the limit leaks between tests.
- Turnstile's test secret `1x0000000000000000000000000000000AA` accepts any token, not only the dummy one, and siteverify answers `hostname: "example.com"`. To test a failing Turnstile, use the fake siteverify (`POST /__turnstile/fail`), and keep `example.com` only in the `previews` and `env.e2e` hostnames (`tests/wrangler-config.test.ts` checks it).
- `wrangler deploy --dry-run` cuts var values at about 35 characters (`"https://api-alter-tracker.club-vanta...."`). A CI check on a value from its output can match a prefix or a short value (a sitekey), not a long one.

**Accessibility and CSS**

- axe checks the contrast of `aria-hidden` text too. Draw decorative words with a pseudo-element and empty alt text (`content: "Sí" / ""`), as `/primera-vez` does.
- Build composed strings in the frontmatter, not as adjacent `{}` expressions in markup: Astro leaves double spaces between them.
- A grid item that is itself a grid needs `align-content: start` when it sits in a multi-column grid row; otherwise the shorter item spreads the extra height between its rows.
- Long links in narrow columns (the footer) need `overflow-wrap: anywhere`.
- A link inside running text needs its own color: the browser's default blue fails axe contrast on the dark background. Copy the `a` rule of `/primera-vez` (paper, underlined, with a `focus-visible` outline).

**Data and copy**

- Excerpts come from the first paragraph of the mazmo post, and the backend reads them again on every sync, so fixing one in the DB does not last. To change one, add it to `src/lib/excerpts.ts`, with text copied word for word from the same post.
- To read a mazmo post, use its API, no browser needed: `curl https://api.mazmo.net/communities/<community-without-+>/threads/<slug-id>`. The full text is in `event.description` (HTML).
- Copy states only what the rules, `docs/contexto.md` or the club's posts say. Do not invent policies or promises.
- Before designing a feature, check it against `docs/reglas-v0.2.md` and `/primera-vez`, not only against the code: the rules may forbid it (they ban coming without a mazmo profile, which `/anotate` needs changed).
- Before a design claims what the backend can detect or do (for example, "flag a banned phone"), check `../alter-tracker-backend/app/models/models.py` and the sync in `app/services/sync.py`: guests belong to one org (unique by org and mazmo account), bans point to a guest, and the sync cancels every non-walk-in RSVP missing from mazmo.

**Specs and plans**

- The user does not read specs or plans. After writing or changing one, have an AI agent review it against the real code before treating it as ready, fix what holds up, and report to the user only the decisions that are theirs and a short summary. Never ask "do you want to read it first?".
- A plan split among parallel agents (one per repo) needs the API contract written first, in one file every agent reads, with exact names, routes and error shapes. Gaps the agents find go back into that file and to the other agents.
- Background implementer agents stop mid-task when the usage limit hits, leaving uncommitted half work in each repo. Do not launch several near the limit, and have them commit after every passing step, not once per task.
- Cross-repo cutovers (backend plus Velvet): a short Velvet outage announced as maintenance is fine, so plan one cutover, not expand and contract phases. Merging Velvet to `main` deploys it (Cloudflare Pages), so "merge without deploying" is not an option.

**Pull requests**

- Workers Previews are built only for pull requests against `main`. A branch built on another unmerged branch still targets `main` and carries its commits: merge in order and rebase the next one onto `main` before merging it.
- Every page change appends to `docs/decisiones.md`, so the second of two parallel pull requests conflicts there. Resolve by keeping both entries, in merge order.

## Where things live

- `src/pages/anotate/` (`/anotate`: the open alter and the form for people without mazmo, plus the `listo`, `cerrado` and `error` pages) and `src/pages/api/anotate.ts` (the form's POST, wires the Worker env to `handleAnotate`).
- `src/pages/index.astro` (home, server-rendered, reads alters), `src/pages/reglas.astro` (also server-rendered because of `output: "server"`; static text of `docs/reglas-v0.2.md`), `src/pages/musica.astro` (the Spotify playlist, link in `src/lib/playlist.ts`), `src/pages/alters.astro` (archive of every alter, server-rendered) and `src/pages/primera-vez.astro` (guide for a first alter, static text taken from the rules and `docs/contexto.md`).
- `src/components/`: one file per section. `src/layouts/Base.astro`: head, fonts, the script that removes broken cover images. `src/layouts/Inner.astro`: the shell of every page but the home (VANTA rail, back link, footer).
- `src/lib/`: `alters.ts` (pick next and past alters, format dates), `get-alters.ts` and `snapshot-cache.ts` (fetch with timeout, cache fallback), `load-alters.ts` (wires them to the Worker env, used by every page that reads alters; `loadAlters` returns `{ alters, source }`, so a page can tell live data from the cached copy), `anotate.ts` (the /anotate POST: rate limit, body size, Turnstile, fields, backend call, masked logs), `www-redirect.ts` (used by `src/middleware.ts`).
- `src/styles/tokens.css`: the only place where colors and scale values are written. `tests/anti-ai-look.test.ts` enforces it.
- `e2e/`: specs, `fake-backend.mjs` and `fixtures.mjs` (scenarios: with-next, no-next, down, slow, and more).
- `public/`: logo SVGs, favicon, `robots.txt` (indexing allowed).
- `wrangler.jsonc`: Worker config. `ALTERS_API_URL` points to the real backend; the `e2e` environment points to the fake one.
- `infra/`: OpenTofu for the Worker and domains. Runbook, credentials and rollback in `infra/README.md`. `.github/workflows/`: `ci.yml`, `deploy.yml` (deploys after CI passes on `main`) and `preview.yml` (one Worker Preview per pull request on workers.dev, URL commented on the PR, deleted on close; Previews read vars only from the `previews` block of `wrangler.jsonc`).
- `README.md`: the Spanish overview for the team.
