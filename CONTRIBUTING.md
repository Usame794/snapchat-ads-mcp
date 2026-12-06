# Contributing

Thanks for helping. This tool can change real ad campaigns that spend real money, so the bar for changes is a little higher than usual.

## Ground rules
- Be kind: see the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Never use a real account in tests, issues or pull requests.** All tests run against a mocked Snap API (`test/helpers/harness.js`). Do not paste tokens, secrets, account/pixel/profile IDs or ad codes anywhere.
- **Do not weaken a safety control to make something work.** If a limit, preview, approval or audit rule gets in the way, open an issue and explain the case.
- **No market-specific defaults.** Anything that depends on a country, currency, language or time zone must be a setting (see `SNAP_DEFAULT_COUNTRY`), not a constant.
- **New write tools** must go through `write(...)` (defined in `src/tools/context.js`; put the tool in the file for its area in `src/tools/`). `test/safety-tools.test.js` lists every mutating tool and fails if one skips the approval, ownership, limit or audit steps.
- Keep the tool names and input schemas stable. If a change must break them, say so clearly in the pull request.

## Workflow
```bash
npm ci
npm test
npm audit --omit=dev
npm run smoke:package   # installs the packed package into an empty folder and starts it (needs network)
```
The card tests (`test/apps-browser.test.js` and `test/interactive-browser.test.js`) open the interactive cards in a real browser. `npm test` skips them unless Playwright is installed (`npm install --no-save playwright` and `npx playwright install chromium`); GitHub runs them in their own job and fails if any is skipped.

The hosted version in `remote/` has an end-to-end check that runs the sign-in, tools and approvals against a fake Snapchat in the local Workers runtime: `cd remote && npm install && cd .. && node remote/e2e.mjs` (it is not part of `npm test`, because it needs wrangler). Run it when you touch `remote/` or the storage and approval code.

Add tests for every change: the normal case, invalid input, and the case where it should be refused. Describe in the pull request what you verified against a mock and what only the real API can confirm.

## Tests that catch crashes before users do
- **Run new tools through the real client.** A hand-made fake client hides the real one (a missing list type crashed two tools that passed their own tests). `test/no-crash-sweep.test.js` runs every tool through the real `SnapClient`, with only the network faked, on empty and on filled lists, and fails on any crash inside our own code. A new tool is picked up automatically; give it plausible arguments in that file's `ARGS` table if its inputs cannot be guessed from its schema.
- **Register every list type.** A new `listPaged(path, "thing")` needs `thing` in `ENTITIES` (`src/snap.js`); the same file checks this.
- **Run it on a real account before calling a tool done.** Read-only tools can be tried safely; say what you could not try.

## Reporting security problems
Do not open a public issue. See `SECURITY.md`.
