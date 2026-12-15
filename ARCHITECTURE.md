# Architecture and design notes

For contributors. Unofficial MCP server (Node ESM) for the Snapchat Marketing API: 96 tools (64 in the default core set), all tests mocked (`npm test`). It runs locally over stdio, and the same tool code also runs as a private-test hosted Worker (`remote/`, see below). Read `README.md` first for setup and the tool table.

## Architecture (src/)
- `tools.js` and `tools/`: how the tools are registered. `tools.js` builds the shared setup and then calls one `register...` function per file, in the order the tools are listed. `tools/context.js` is the shared setup (safety settings, approval store, account and time zone lookups, and the `read()` and `write()` helpers every tool goes through); `tools/shared.js` holds the small shared helpers (the answer wrapper, list results, errors). One file per area: `connect.js` (login and account choice), `lookup.js` (lists and single items), `catalogs.js`, `insights.js` (reports and audits, read-only), `status-and-budget.js`, `copy-and-clone.js`, `creatives-and-ads.js`, `squad-settings.js`, `launch.js`, `bulk-and-audiences.js`, `lead-and-app-ads.js`, `remove.js` (delete) and `cards.js` (interactive cards). To add a tool, put it in the file for its area; a test fails if a file in `tools/` is not registered from `tools.js`.
- `portfolio.js`: several accounts side by side, from the settings files the owner lists in SNAP_PORTFOLIO_FILES (read-only).
- `hygiene.js`: billing, unused media, audience health, funnel, catalog feed status (read-only). `toolsets.js`: tool groups for SNAP_TOOLSETS (a test fails when a new tool is not in a group).
- `controls.js`: frequency cap and ad schedule planners. `advice.js`: hourly report, creative comparison and budget advice (read-only suggestions).
- `intel.js`: Audience Insights, the public Ads Gallery, Conversions API test events (the token goes only to tr.snapchat.com; the real events endpoint is never called).
- `score.js`, `impact.js`: the optimization score (read-only, built from the same checks as the audits). `checks.js`: landing page checker (https only, public addresses only, redirects followed by hand), anomaly check, blended ROAS (read-only).
- `catalog-ads.js`: product set filter rules, dynamic template / creative builders and DPA audiences (Snap's Dynamic Product Ads guide).
- `insights.js`: audience size, spend pacing, ad preview (read-only). `prompts.js`: the playbooks (MCP prompts).
- `setup.js`: the guided `setup` command; `oauth.js`: authorization link, code exchange and ad-account list (used by `setup` and the `snap_connect` tool). `manifest.json` + `scripts/build-mcpb.js`: the Claude Desktop extension (`npm run pack:mcpb`).
- `cli.js`: npm command (`npx ads-mcp-for-snapchat`): no command starts the server; `setup`, `init`, `where`, `save-secret`, `auth`, `check`, `weekly-report` run the setup scripts. `index.js`: MCP server entry. `tools.js`: all 80 tool definitions (zod schemas, handlers).
- `snap.js`: `SnapClient` (token refresh, retry), `ENTITIES` (campaign, adsquad, ad, creative, media, segment), sanitize-for-create/update helpers, `createEntity/updateEntity/getEntity/listChildren`, `upload`.
- `env.js`: `.env` loading, `setEnvValue` (writes a value without printing it) and `dataDir` (the project folder for a git checkout; `~/.ads-mcp-for-snapchat` for a copy inside `node_modules`; `SNAP_HOME` overrides). The default change log and `exports/` live there too.
- `changes.js`: plan functions (status, budget, exclusions, rename, bid, targeting, schedule), `applyChange` (logs before/after), `containsDeep`, `planUndo`.
- Feature modules: `formats.js` (SNAP_AD, Story and Collection builders, ad type per creative type, CTA list), `copy.js`, `clone-ad.js`, `bulk.js`, `bulk-edit.js`, `influencer.js`, `influencer-batch.js`, `create.js`, `creative-tools.js`, `readers.js`, `report.js`, `async-report.js`, `audit.js`, `fatigue.js`, `customer-list.js`, `delete.js`.
- `storage.js`: where the change log and audit log live. Files by default; a hosted build plugs in a database with the same three calls (`append`, `read`, `stamp`). `brand.js`: the server's title, description, website and icon (kept equal to `assets/logo.svg` by a test). `apps.js` + `apps/`: the interactive cards (`theme.css` is the shared look; raise `CARD_REVISION` whenever a card changes, because chat apps keep a card page by its address).
- `policy.js` (limits and market settings, validated at startup), `approval.js`, `ownership.js`, `activation.js`, `audit-log.js` (see "Safety design").
- `scripts/`: `check.js`, `get-refresh-token.js`, `save-secret.js` (clipboard or `--stdin`, via `src/clipboard.js`), `smoke.js` (9 live read checks), `live-create-creative.js`, `weekly-report.js`.

## Known structure debt
- **(Done) `src/tools.js` used to be one 2,300-line function.** It is now a short list of calls, and each area of tools has its own file in `src/tools/` (see "Architecture"). The move changed no behaviour: the tool list, order, titles, descriptions, schemas and hints were compared byte for byte before and after in six settings (full, hosted, read-only, lite, legacy, default).
- **No linter or formatter.** Style is kept by review and `.editorconfig`. Adding one is a separate decision because it would add development dependencies.
- **The packed package is checked.** `npm run smoke:package` installs the tarball into an empty folder, starts it and lists the tools (it runs in CI), because a file missing from `files` in `package.json` would only show up for people who install from npm.

## Safety design (keep it)
- Writes go through one path in `tools/context.js` (`write`): preview with a single-use `approval_token` (`approval.js`), ownership check (`ownership.js`), audit intent/result (`audit-log.js`). `confirm=true` without the token of that exact preview sends nothing.
- Everything created is PAUSED. Status is only ACTIVE or PAUSED.
- Limits live in `policy.js`, validated at startup (invalid = server does not start): absolute daily budget / bid / lifetime / activation ceilings, +100% budget and +50% bid per step and per 24h, minimum daily budget. 20 items per bulk action (fixed).
- Each change is read back and verified (`containsDeep` compares only changed fields), then appended to `changes.log.jsonl` with before/after so `snap_undo` works (it refuses if the object changed again).
- Multi-step flows stop at the first failure. `snap_delete` is guarded: paused, no spend in 30 days, no active children, exact name typed.
- Reads retry on 429/5xx/network with backoff. Writes retry only on 429, so a create or claim is never repeated.

## Snap API quirks learned the hard way
- OAuth redirect URI must be https (`https://127.0.0.1/callback`); `localhost` is rejected. The client secret is shown once.
- `claim_media_by_ad_code`: `ad_code` and `profile_id` go as QUERY params (a JSON body gives a 500). Ad codes are single-use and one-way; expired codes are not consumed.
- Reading ad squads needs `return_placement_v2=true` if you plan to re-create them. `catalog_vertical` must be stripped on create. Keep `render_type` for ads. A creative's product set must match the ad squad's.
- Breakdown stats are paged: follow `paging.next_link` (`collectBreakdown`). `report_dimension` values: country, gender, age, region, dma, make. Conversion fields do not work with `dimension=`.
- Chunked media upload: INIT/ADD/FINALIZE, 30 MiB chunks, up to 1 GB.
- Snap's default attribution (1-day view) overstates results vs last-click store data. Use Snap numbers to compare trends, not as revenue.

## Hosted version (`remote/`)
A Cloudflare Worker that serves the same `registerTools` over HTTP. `worker.js` wraps Cloudflare's OAuth provider; `auth.js` is the consent page, the Snapchat redirect and the allowlist (`ALLOWED_MEMBERS`); `user-session.js` is one Durable Object per user that builds the tools for that user only; `store.js` and `approvals.js` keep the change log, audit log and approval codes in that user's own SQLite database (the server is rebuilt for every request, so nothing may live in memory); `crypto.js` derives the user id and encrypts the Snapchat refresh token. `remote/e2e.mjs` runs the whole flow against a fake Snapchat in the local Workers runtime (not part of `npm test`). Details and known gaps: `remote/README.md`, `remote/DESIGN.md`.

## Not built
- Independent review and Snap's confirmation: the hosted version is open to anyone with a Snapchat login and has per-IP and per-person rate limits, but it has had no independent security review, the operator can decrypt stored tokens, and Snap has not confirmed that one shared app may serve other advertisers.
- Non-WEB_VIEW creatives (Collection, Story, video formats), product set creation, position-level reports, lifetime / reach-and-frequency budgets, custom location targeting.
- Not run live on their own: `snap_create_creative`, `snap_create_ad` (ran inside the influencer flow), campaign-level `snap_set_daily_budget`, a successful `snap_delete` of an ad squad / ad / audience, real-data customer-list upload.

## Working rules for contributors
- Run `npm test` after every change. Run `npm run smoke` (needs real credentials) after touching the API client.
- Never commit `.env`, `changes.log.jsonl`, or `exports/`. Never print secrets or paste them into chat.
- Test live changes only on paused throwaway objects, and clean them up in Ads Manager.
- Keep identifiers (account, pixel, profile IDs, ad codes) and anything specific to one market or one business out of committed files and tests.
- A new write tool must go through `write` (defined in `src/tools/context.js`; tools live in the files of `src/tools/`), so it gets the preview/approval, ownership check, spend limits and audit trail. `test/safety-tools.test.js` fails if a mutating tool bypasses them.
