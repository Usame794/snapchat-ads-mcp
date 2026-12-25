# Changelog

## 0.11.36 (2026-12-25)

- The GitHub release page for each version now shows that version's CHANGELOG entry (it said only "See CHANGELOG.md"). It is built by `scripts/release-notes.js` when the release runs, so it needs no extra step.
- Reports, the dashboard and the campaign board now show leads (Snap lead forms) and sign-ups, with their cost per result. Before, only purchases were read, so a lead campaign looked like it had no results and was flagged "No purchases".
- New manual workflow "backfill release notes" (Actions tab > Run workflow) that fills the description of every existing GitHub Release from the CHANGELOG. Nothing else is changed.

## 0.11.35 (2026-12-23)

- New ad squad goals `APP_SIGNUP` and `APP_ADD_TO_CART` (app ads). No conversion window is sent for them; Snap lists only its 28-day window for these goals and picks it.
- `snap_create_campaign` takes `promotion_type` (`APP_INSTALL` or `APP_REENGAGEMENT`) for APP_PROMOTION campaigns, as Snap's campaign objective allows.

## 0.11.34 (2026-12-22)

- `snap_set_daily_budget` also sets a lifetime budget (`lifetime_budget`) on an ad squad or a campaign that has one. Give one of the two. Snap accepts a lower lifetime limit on a campaign only down to 1.1 times what it already spent. A campaign with its own budget (Smart Budgets) is changed with the same tool on the campaign.
- `snap_create_adsquad` takes `lifetime_budget` with `end_time` instead of `daily_budget`.

## 0.11.33 (2026-12-22)

- App campaigns: `snap_create_campaign` takes `ios_app_id` (App Store id) and `android_app_url` (Google Play package name), which Snap needs to track installs and in-app events (its `measurement_spec`).
- `snap_create_adsquad` with an app goal and `snap_app_id` now asks Snap whether the app can use that goal and shows Snap's answer in the preview. It never blocks; if Snap cannot be asked, the preview says so. `snap_api_get` can also read `/mobile_apps/...`.

## 0.11.32 (2026-12-22)

- Campaign budget (Snap's Smart Budgets): `snap_create_campaign` takes `daily_budget` and `goal` (plus `bid_strategy`, `target_cost`, `pixel_id`, `conversion_window`). Snap then shares the budget across the ad squads, and every ad squad in that campaign uses the campaign's goal and bid strategy and takes no budget of its own. `snap_create_adsquad` reads this from the campaign by itself. Not for catalog campaigns (Snap does not offer it there). Minimum 20 a day, as Snap states.
- App goals in `snap_create_adsquad`: `APP_PURCHASE`, `APP_REENGAGE_OPEN` and `APP_REENGAGE_PURCHASE`, with the new `snap_app_id` (the Snap App ID) and `app_install_state` (default INSTALLED, which Snap requires for re-engagement). The ad squad gets `event_sources` and the app install targeting. Re-engagement ads are Deep Link, Collection or Story ads.
- Catalog ad squads can now track app events: give an app goal and `snap_app_id` instead of a pixel.
- Still not possible: a "fallback to the product page" setting. Snap's API documents no such field.

## 0.11.31 (2026-12-22)

- New card for `snap_change_impact`: in Claude it now shows each measured change with a verdict tag (better, worse, no clear change, too early), a before and after table (spend a day, ROAS, cost per purchase, swipe rate) with the change in each, and the other changes made in the same period. Names are shown as plain text. Cards have a new address (revision 9). Apps without cards get the same data as before.

- Hosted connector: the address now works with or without `/mcp`. Before, pasting `https://ads-mcp-remote.ads-mcp.workers.dev` (no `/mcp`) let you sign in and then ended with "no MCP server was found at the provided URL". MCP requests sent to the root address now go to `/mcp`; opening the address in a browser still shows the home page. The home page also says the address must end with `/mcp`.

## 0.11.30 (2026-12-15)

- New tool `snap_change_impact` (96 tools now): did a change help? It compares the days after a change with the same number of days before it (the change day is left out) for spend a day, ROAS, cost per purchase and swipe rate, and says better, worse, no clear change or not enough data. It uses one stats call per change, lists other changes made to the same item in the same period, and says plainly that it is a before and after comparison, not proof. With no id it measures the latest changes this server made; for a change made in Ads Manager, give the id and the date (`changed_on`). A change with less than one full day after it is reported as too early, with the day to check again. Read-only.

## 0.11.29 (2026-12-15)

- New tool `snap_optimization_score` (95 tools now): scores the ad account from 0 to 100 (read-only). It judges up to 7 areas (ads can deliver, conversion tracking, return on spend, buyers excluded, frequency, ad variety, engagement), shows the points each area lost, names the ad squads that cost them, and points to the tool that fixes each one. Ad squads under paused campaigns are not counted, and areas that do not apply are left out, with a note when the score is rough. It is a health score from this server's own checks, not a score from Snap. New card shows the number, the grade, "Do this first" and each area. Cards have a new address (revision 8).
- Clearer preview card before every change. What changes now has its own box, with the old value next to the new one ("10 → 12 +20%", "PAUSED → ACTIVE", a new name, a new end date), per item when several change. New items get a "What will be created" box with their settings and a PAUSED tag, and skipped items are listed in one line. The order is: what changes, then anything to check, then what it does to spending. Anything the card cannot read is shown as before. Cards have a new address (revision 7), so apps load the new version.

## 0.11.28 (2026-12-14)

- Compact tool list (hosted): descriptions are no longer cut in the middle. Before, a text was cut at "e.g." ("2-letter codes, e.g.") and 7 long first sentences ended in "…" (`snap_account_details`, `snap_start_here`, `snap_set_bid_strategy`, `snap_set_placement`, and `ad_type` and `dpa_mode` of `snap_create_adsquad`). No tool was removed and nothing a tool does changed.
- Live checks (14 December 2026, all paused): lead creative and lead ad, App Install and Deep Link creatives and an app ad, Story creative and Story ad, and the audience tools (create, add, remove, rename) all worked on a real account. The Story tile image text now says it must be 3:5 portrait.

## 0.11.27 (2026-12-13)

- New card: `snap_report` now shows its answer as a chart in Claude. Day by day and hour of day as bars (switch between spend, purchases and ROAS), this period against the one before as paired bars with the change in each figure, and spend by ad squad, ad or audience as a ranked list. Apps without cards get the same data as before.
- Faster follow-up questions: read-only tools keep Snap's answers for 30 seconds (`SNAP_READ_CACHE_SECONDS`, `0` turns it off), so asking again about the same campaigns does not call Snap again. Tools that change something, and every safety check before a change, always read fresh, and any change empties the cache.
- Faster, cheaper conversations: the tool list sent to the AI at the start of each conversation is about 11% smaller (hosted: about 30,000 to 26,700 tokens). The `$schema` line, the id pattern and the default `execution` entry are no longer sent (tool calls are still checked in full), the approval and date parameter texts are shorter, and the end date text is no longer cut off in compact mode. No tool was removed and nothing a tool does changed.

## 0.11.26 (2026-12-12)
- **Add or remove people in an existing audience (new tools `snap_update_audience_users` and `snap_update_audience`, 94 tools).** Until now a customer list could only be created new. The new tool adds emails or phone numbers to an audience you already have, or removes them, from a local CSV, a pasted list, or (hosted) a public CSV link. Values are normalised and SHA-256 hashed before anything is sent, only counts are shown in the preview, the audience must belong to the ad account, every change is logged without raw values, and it always waits for confirmation (never auto-applied). Removing cannot be undone by `snap_undo`; add the same people again. `snap_update_audience` edits an audience's name, description and retention (only the fields you give), with a before and after preview.

- Hosted connector: the logo is now also served as a PNG (`/favicon.ico`, `/icon.png`, `/apple-touch-icon.png`) and linked from the home page, because some apps only show PNG icons.
- Fix: `snap_create_lead_form` now always sends `default_end_page` (headline and description), the field Snap requires; before, Snap refused every form with error E25022. `end_page` takes optional `headline` and `description`, plus the optional button (`call_to_action` and `url`).

## 0.11.25 (2026-12-10)

- Maintenance: the build and release workflows now use newer versions of `actions/checkout`, `actions/setup-node` and `sigstore/cosign-installer`. No change to the tool itself.

## 0.11.24 (2026-12-10)

- **The display name is now "MCP for Snapchat Ads"** (README, connector and login pages, `manifest.json`, `server.json` and the docs). The package name `ads-mcp-for-snapchat`, the repository name and the connector address are unchanged.
- Docs: the README, the Arabic README and the directory text now say the lead form problem is known (Snap error E25022), and the examples no longer promise lead campaigns.

## 0.11.23 (2026-12-08)

- **Two more ready-made reports** (prompts): `monthly_report` (the month against the month before, best and weakest campaigns, next month's actions) and `campaign_comparison` (two campaigns side by side with a verdict). Both read only, English by default or Arabic with `language: ar`.
- **Arabic README** (`README.ar.md`).

## 0.11.22 (2026-12-08)
- **Very big accounts (over 10,000 ads or creatives).** A search by name could miss a creative or ad made a minute ago, because Snapchat does not sort its lists and one call reads at most 20 pages of 500. Now: `snap_get_entity` can read one **creative** by its id (the sure way to check something new); the lists and `snap_find` take `max_pages` (up to 100, so up to 50,000 items); the lists take `newest_first`; incomplete lists say plainly that "nothing found" proves nothing and how to check; and `snap_account_details` follows Snapchat's pages and takes `offset` (interaction zones were cut at the first 50 with no way past them).
- **A weekly health check of the public connector** (`.github/workflows/live-health.yml`, `scripts/live-health.js`): every Monday it checks that the hosted connector answers, that its sign-in discovery and the 401 on `/mcp` are right, that the privacy and terms pages are served, and that npm shows this repository's version. A failure turns the run red and GitHub emails the maintainer. If you add the optional `SNAP_*` secrets it also runs every read-only tool on a real account (`verify`).
- **A shareable weekly report** (prompt `weekly_report`, English by default, or Arabic with `language: ar`): headline, the numbers with the change against last week, what worked, what did not, three actions, written to paste into WhatsApp or email. It only reads. `weekly_review` also takes `language`.
- **Auto-apply is verified live.** Creating a paused campaign through the hosted connector was applied by the first call, with no click, and showed as PAUSED in the account.

## 0.11.21 (2026-12-07)
- **Hosted: changes that add no spending are applied straight away (no Apply click per ad).** Creating a paused ad, copying a campaign, renaming and the like are now done by the AI's first call and reported as done; the audit log and `snap_undo` work as before. Anything that could spend money (enabling, a higher budget), delete or undo, or send a customer list or test event still stops at a preview you apply. Off for the local version unless `SNAP_AUTO_APPLY=1`; on the hosted connector a person turns it off with `snap_connect` (`auto_apply: false`) and the operator with `HOSTED_AUTO_APPLY=0`.

## 0.11.20 (2026-12-07)
- **Hosted: no more approval links.** A colleague who had picked "approve every change on a page" on the sign-in page was handed a link for every single ad, copy and campaign. The approval page is now off for everyone by default (the sign-in page no longer offers it, and old "page" choices are ignored), so nothing is waiting for a click in a browser. The preview, the approval code and your AI app's own permission prompt stay. An operator can switch the page back on with `HOSTED_PAGE_APPROVAL=1`. The old `HOSTED_INCHAT_APPROVAL` setting is gone.
- **Fewer clicks for a plan of several changes.** The instructions the server sends to your AI now say: once you said yes to a plan, do not ask or press Apply again for each item; use the batch tool when there is one, otherwise apply each previewed item straight away within what you approved.
- **Security review of the hosted connector** (`docs/security-review-hosted.md`), with four small fixes: a long preview no longer breaks the approval page (it is shortened, with a note, instead of being cut mid-text); the approval link is no longer sent in a Referer header; the test-only Snapchat address setting is ignored unless the Worker's own address is local; and the approval page says when it shortened the details. The report also lists the decisions left for the owner (the default approval choice and the spending cap).

## 0.11.19 (2026-12-06)
- **A clearer message when an approval was already used.** If the preview card's Apply button has already made the change, the chat's confirm call is refused (nothing is repeated). The message now says that the change is most likely already in place and to look it up, instead of just saying the token was used.
- **Catalog Collection ads are now verified live.** `snap_create_dynamic_collection_creative` was run on a real catalog account: Snap accepted the elements, the interaction zone, the dynamic Collection creative, a catalog ad squad and the ad (all paused). On a very large account, searching by name cannot reach the newest creatives and ads, so check a new item by its id.

## 0.11.18 (2026-12-06)
- **Preview cards: warnings first, and a calm line when nothing spends.** In a preview, every warning (an ad of the wrong type for its squad, a duplicate, a budget far above normal, read-only mode) now sits in one coloured box at the top, so it can no longer be missed under the money line. A change that adds no spending ("Does not add daily spending.") shows as a small grey note, while a change that adds spending (raising a budget, enabling) stays big and bold. Only the look of the cards changed: what the tools return, the limits and the approvals are the same.

## 0.11.17 (2026-12-06)
- **Catalog Collection ads (new tool `snap_create_dynamic_collection_creative`, 92 tools).** Until now a catalog Collection ad came out as a plain web-link ad, because only static Collection ads (your own pictures and links) could be made. The new tool makes the real thing: 2 to 4 product tiles and a product row that Snap fills from a product set with a dynamic template, then a COLLECTION creative with render type DYNAMIC. Make the ad squad with `ad_type` COLLECTION and the same product set, then `snap_create_ad`. Everything is created paused, with a preview first. Built from Snap's Dynamic Collections Ads guide with mocked tests; **not yet run on a live account**, so try it on a test catalog first.

## 0.11.16 (2026-12-02)
- **Bid strategies and radius targeting are now verified live.** All three bid strategies (max bid, target cost, auto-bid), switching between them with undo, and point-radius targeting were run against a real Snapchat account (everything stayed paused). The ad squad preview now also lists the places a radius covers ("5 kilometers around 24.7136, 46.6753"), so the circle is part of what you approve. Lead ads and app ads are still checked by mocked tests only.

## 0.11.15 (2026-11-30)
- **Tidier inside, same tools.** The code that registers the 91 tools was one 2,300-line file; it is now one small file per area in `src/tools/` (reads, reports, creating, changing, audiences, cards). Nothing changes for you: the tool list, titles, descriptions, inputs and previews were compared byte for byte before and after.
- **The packed package is checked in CI.** Every change now installs the real npm package into an empty folder, starts it and lists the tools, so a missing file can no longer slip into a release.
- **The MCP SDK floor is now 1.32** (it was declared as 1.0, but the code has needed the 1.32 line for a while).

## 0.11.14 (2026-11-30)
- **Every tool now has a title.** All 91 tools already said whether they only read or can destroy something; each now also has a short title ("List campaigns", "Set bid strategy") that apps and directories show instead of the technical name. Anthropic's connector directory asks for both. No tool name or input changed.

## 0.11.13 (2026-11-29)
- **The dashboard opens faster the second time.** `snap_dashboard` now keeps its answer for 2 minutes per ad account and period, so opening the card again, or going back to a period you already looked at, is instant instead of waiting 10 to 15 seconds on a big account. The cache belongs to one person and is never shared between ad accounts or people. `DASHBOARD_CACHE_SECONDS=0` turns it off. Numbers can be up to 2 minutes old.

## 0.11.12 (2026-11-29)
- **Automatic release: npm publish no longer sends the access flag or a placeholder token.** The first two attempts to publish through npm trusted publishing were refused with "OIDC permission denied". Nothing changes for users.

## 0.11.11 (2026-11-29)
- **Automatic release: npm publishing without a token.** The release now publishes to npm through npm trusted publishing (the repository is trusted on npmjs.com), because the token needed a one-time code from an authenticator and could not publish from a workflow. Nothing changes for users.

## 0.11.10 (2026-11-29)
- **Automatic release: the Worker deploy now installs its packages first.** The first automatic release built the hosted connector without them and failed with "Could not resolve zod". Nothing changes for users.

## 0.11.9 (2026-11-29)
- **Releases no longer need a hand-pushed tag.** Merging a pull request that changes the version in `package.json` now creates the tag and starts the release (tests, Claude Desktop file, npm, MCP Registry, hosted Worker) by itself, when the repository variable `AUTO_PUBLISH` is `true`. A release is now: `node scripts/bump-version.js X.Y.Z`, pull request, merge.
- **Confirm once, not every time.** After you have confirmed the objective, budget, targeting and goal for a plan, Claude no longer asks again for each ad squad or ad under it. It asks again only if you change something or start a new campaign.
- **Claude now confirms before creating.** The instructions sent to the AI tell it to check the objective, daily budget, targeting and goal or bid with you in one short message before it creates a campaign, ad squad or ad, and to ask when you left one out, instead of guessing. Small edits to existing things are not slowed down. Previews and the paused-by-default rule are unchanged.

## 0.11.8 (2026-11-29)
- **Hosted: you can switch ad account from the chat.** With changes allowed, `snap_connect` used to refuse and say to sign in again, but the sign-in does not ask which account, so people with several ad accounts (an agency, or a business with 13) were stuck on the first one. It now switches at once and says which account is in use. Safety is unchanged: every preview names the account, an approval only works for the account it was made for, and ownership is checked on every write.

## 0.11.7 (2026-11-29)
- **Dashboard card: the period buttons no longer disagree with the numbers.** On a big account the data takes 10 to 15 seconds, and the card highlighted the new button at once while still showing the old period, and ignored clicks made while it loaded. It now says "Loading the last N days...", dims the old numbers, remembers the latest click and runs it next, and keeps loaded periods for two minutes so going back is instant.
- **No more "1,000,000,000" limits.** With no spending cap (the hosted default), `snap_start_here`, the setup card and the approval preview now say there is no cap instead of showing the internal sanity bound as if it were a limit.

## 0.11.6 (2026-11-29)
- **All three bid strategies.** `snap_create_adsquad` now takes target cost (`TARGET_COST`) as well as max bid and auto-bid, and `snap_set_bid_strategy` can switch an existing squad to auto-bid (no bid; the preview says it removes the bid cap) and back, with undo. Snap's goal rules for each strategy are checked before anything is sent, and target cost is refused for SKAdNetwork app squads. Built from Snap's reference with mocked tests; not yet run on a live account.
- **Start card: audits and advice answer in Claude's reply.** The "See performance", "Why isn't it delivering?", "Check tracking" and "Where to move budget" buttons now post the question into the chat, so Claude runs the tool and answers with all the detail, instead of dumping raw data inside the card. Quick things (connecting, choosing the account, finding by name) still answer in the card. If the chat app cannot take a message from a card, the button falls back to the old behaviour with a short line, never raw JSON.
- **New tool `snap_bid_estimate`** (91 tools): Snap's bid range for a goal before you spend, for an existing ad squad or planned targeting, compared with the bid in use (below, in range or above). Built from Snap's Bid Estimate reference with mocked tests; not yet run on a live account.
- **Hosted: "Allow changes" is ticked by default** on the sign-in page, so people can launch and edit from the start (it used to start read-only, which looked like Snap's own read-only server). Unticking it still gives a read-only connection. A read-only connection now says exactly how to fix it: remove the connector and sign in again with "Allow changes" ticked, and that a new chat is not enough. `snap_start_here` shows the same as a warning, and its "changes allowed" line no longer says spending limits apply when there is no cap. New setting `SNAP_READ_ONLY_HINT`.
- README: install steps for Claude Code and Cursor, a "Who it is for" section and a "What the reports measure" table.
- README and docs: a "Let your AI set it up" prompt with a setup guide file for AI assistants (`skills/ads-mcp-for-snapchat/SKILL.md`, also an Agent Skill), config for Codex, Gemini CLI, VS Code and Windsurf, and "free and open source" as a headline.

## 0.11.5 (2026-11-28)
- README: the full tools table is back on the front page, grouped by purpose with launching campaigns and every ad format first (all 90 tools, kept complete by a test).
- **README rewritten as a front page.** What you can ask, why this one, a 2-minute setup for Claude and ChatGPT side by side, how safe it is (including that the hosted connector has no spending caps), and an honest status. The full reference moved to `docs/` (tools and ad formats, running it locally, the hosted connector, ChatGPT, safety and settings, status), with nothing removed.
- **The hosted connector's home page** now explains what it does, what to ask, and how to connect, with the right address and the no-cap and trust notes.
- npm keywords added.

## 0.11.4 (2026-11-27)
- **Hosted: no approval links by default; the page is something you can ask for.** Your AI shows a preview and your AI app's own permission prompt is your approval. On the sign-in page (when you allow changes) you can add the approval page for changes that spend money or delete things, or for every change. Everyone connected before now gets no links.
- **More campaign types.** Lead generation (`snap_create_lead_form`, `snap_create_lead_creative`, goal `LEAD_FORM_SUBMISSIONS`), App Install and Deep Link ads (`snap_create_app_creative`, goal `APP_INSTALLS`), new goals `LANDING_PAGE_VIEW` and `STORY_OPENS`, and point-radius targeting (`circles`). Built from Snap's reference with mocked tests; not yet run on a live account.
- **Story, Collection, App Install, Deep Link and Lead ads now have an ad squad to go in.** `snap_create_adsquad` takes `ad_type` (a Story or Collection ad could not be added to the web-link squads it used to create). Snap's goal and ad type table is checked before anything is sent, and `snap_create_ad` warns when the ad does not match its squad.
- **Hosted: no spending caps.** The hosted connector no longer limits budgets, bids or how fast they may rise; each person decides the amounts and approves every change on the approval page (which shows the spending effect). Everything else stays: previews, the approval page, everything created paused, ownership checks, the audit log, undo, and Snap's own minimum budget. The local version keeps its limits. New setting `SNAP_LIMITS=off` (what hosted uses); the operator can restore the defaults on hosted with `HOSTED_LIMITS=on`.
- **The hosted connector now does everything the local one does.** It serves all 90 tools (about 29,000 tokens of tool list instead of 20,000), including pixel audiences, lookalikes and customer lists. The three tools that need a file on a computer have hosted versions: `snap_upload_customer_list` takes pasted `values` (up to 5,000) or a public `csv_url` (up to 20 MB) and hashes them in memory (raw emails and phone numbers are never stored, logged or shown, and only hashes go to Snapchat); `snap_report_async_download` returns the rows (cut to a size limit) instead of saving a file; `snap_upload_media` is replaced by `snap_upload_media_from_url`. Every change still goes through the approval page.
- The audit log never records the raw values of a customer-list upload.

Last fixes from the release audit.

- **Upload from a link (local version):** a public-looking name that points at a private address (for example one that resolves to `127.0.0.1` or a home-network address) is now refused, at every redirect.
- The "not approved" page and the package description no longer say "private test" or "local only".
- `scripts/smoke.js` no longer prints your Snapchat display name. One test that needs a git checkout is skipped when there is none (for example in a tarball copy).
- **Stop works:** when you press stop in your AI app, the tool call now stops sending requests to Snapchat (a long report no longer keeps running). A stopped change says its outcome is unknown, so read the item back before trying again.
- CI now also runs the hosted end-to-end check (local Workers runtime) on every push.

## 0.11.3 (2026-11-26)
- **Hosted connector: you approve each change outside the chat.** When your AI asks to apply a previewed change, it now gets a link to a page of the service instead of applying it. You open it in the browser you signed in with, check the change and press Approve. The AI cannot press it: the page needs a signed cookie that only your browser holds. The approval code is not used up while waiting, so the AI repeats the same call after you approve. Nothing changes on the local version. If you connected before this release, remove the connector and add it again once so your browser gets the cookie. `HOSTED_INCHAT_APPROVAL=1` switches the page off.

## 0.11.2 (2026-11-26)
More fixes from the release audit.

- **Token refresh**: requests that run at the same time now share one refresh instead of each making their own (Snap may rotate the refresh token on every refresh, so parallel refreshes could leave an old one saved and force a reconnect). Retrying on server errors is now decided by the caller, not by whether the address contains `access_token`, so Conversions API test events are no longer repeated.
- **Local files are only read from one folder**: `~/SnapAds` by default (created if missing; the Desktop extension has a setting for it). Set `SNAP_MEDIA_DIR` to another folder, or to `any` to allow files from anywhere. If you uploaded from other folders before, move the files or set `SNAP_MEDIA_DIR`.
- **Hosted connector**: the consent page and README now say plainly that the approval code is not a human approval and that your AI app's permission prompt is the real one. (The connector already starts read-only; changes need a tick on the consent page.)

## 0.11.1 (2026-11-26)
Fixes from the release audit (read tools that did not match Snapchat's published API).

- **Invoices**: amounts (`amount_cent`, in cents), document numbers and statuses are now read, so an overdue invoice shows its amount and the unpaid total is right. Invoices are listed per ad account; the old note saying they belong to the billing center was wrong. The invoice PDF is no longer included in answers.
- **Transactions**: amounts (`total_amount`) are kept instead of dropped.
- **Public profiles**: the list is now requested from Snapchat's business API host, where it lives. It needs the `snapchat-profile-api` permission, which is off by default so a login can never fail for an app without it. To turn it on, set `SNAP_PROFILE_SCOPE=1` and connect again. Without it, profile ids are still read from existing creatives.
- **Removed** the lead count and sponsored content options of `snap_account_details`: Snapchat documents no such endpoints (use lead forms, and `snap_competitor_ads` for ads from the Ads Library).
- Lists ask Snapchat for at least 50 rows, its minimum page size.

## 0.11.0 (2026-11-26)
The hosted version grew up and the local one gets everything it learned: shorter answers, a first-run guide, more tools, and fixes found by real accounts.

**New**
- **`snap_start_here`**: a first-run guide (who is connected, read-only or not, limits, ad account or a list to pick from, a snapshot, warnings, eight things to say next). In apps that draw cards it shows a start card with a progress bar and one-tap first wins.
- **`snap_find`**: find campaigns, ad squads or ads by name (Arabic spellings are treated alike). `snap_connect` takes an ad account name as well as an id.
- **`snap_account_details`**: one tool for many read-only lists: invoices, transactions, lead forms, a lead count (no lead details), mobile apps, event details, interaction zones, offer disclaimers, phone numbers (masked), sponsored content, organizations, organization pixels, media stats, catalog products.
- **`snap_account_admin`** (settings, billing centers, who has access with which role, emails masked) and **`snap_list_profiles`** (public profiles; if Snapchat offers no list, read from the account's own creatives). Creatives now pick the only public profile automatically.
- **`snap_upload_media_from_url`**: upload a JPEG, PNG, MP4 or MOV (up to 32 MB) from a public https link, for the hosted version. https only, public domain names, redirects checked.
- **More targeting lookups**: genders, advanced demographics, carriers, connection types, iOS and Android versions, device models, postal codes.
- **Lite tool set** (`SNAP_TOOLSETS=lite`: 24 tools, about 7,800 tokens instead of about 25,500) and `SNAP_COMPACT=1` for short descriptions in any set.
- **Overdue invoice warning** in `snap_billing_check`.
- **Short answers**: the server tells the AI to answer with the finding first, a few bullets and one next step. `snap_spend_pacing` lists only the ad squads that need attention (`show_all` for everything).
- **Cards**: a start card; the preview card shows "Already applied" instead of an error plus Apply when an approval was already used.
- **Hosted**: one switch (`PAID_PLAN = "1"`) raises the request and rate limits after subscribing to Cloudflare's paid plan; sign-in errors explain what to do.

**Fixed**
- Daily reports start at midnight in the ad account's own time zone, including across clock changes (daylight saving). Without this the hosted dashboard failed for any account outside UTC.
- `snap_delivery_check`, `snap_spend_pacing` and the dashboard no longer fail on accounts with thousands of campaigns (fewer requests per call, scoped reads).
- `snap_account_admin` and `snap_list_profiles` crashed on unregistered list types; found on a real account and now guarded by tests.

**Tests**: a sweep runs every tool through the real client on empty and filled lists and fails on any crash inside our own code; another check makes sure every list type the code asks for is registered; the hosted end-to-end check runs the recent read tools in the real Worker runtime.

**Counts**: 87 tools in all, 62 in the default core set.

## 0.10.0 (2026-11-25)
The biggest release so far. It also contains 0.9.10, which was never published on its own.

**New**
- **Hosted version** (`remote/`, not part of the npm package): the same tools as a connector you add by address in an AI app that supports remote MCP servers, running on Cloudflare. Sign in with Snapchat, read-only unless you allow changes, the same previews, approval codes and spending limits, one private database per person, `snap_disconnect` to delete your data. The operator can open or restrict sign-in (`ALLOWED_MEMBERS`, `*` for everyone), block a person (`BLOCKED_MEMBERS`) and switch changes off for everyone (`HOSTED_READ_ONLY=1`). It has rate limits and log trimming, and serves `/terms`, `/privacy` and `/support`. It is unofficial, has not had an independent security review, and was tested with Claude only.
- **`snap_delivery_check`** (read-only, core set): why is an active ad squad not spending? Checks the campaign, schedule, ads and their review, budget, pixel and ad account, and says whether each squad is delivering, blocked (with the reason) or has no clear cause. It never guesses: a cut-off ads list is confirmed per squad, and blocked squads cost no extra Snapchat requests.
- **Catalog (dynamic product) ads** are reachable from the default tool set: the six catalog tools (list catalogs, product sets and templates, create a product set and a layout, feed status) joined the core set, which is now 55 tools.
- **Cards:** a shared dark and light theme and a cleaner look on all six cards, a Light mode / Dark mode button on each, a clear delete card (names what goes, says it is permanent, asks you to type the name), and a revision number in every card address so a redesign is never served from a chat app's saved copy.
- **Name, description, website and icon** for the server (`assets/logo.svg`).

**Safer**
- **Privacy:** `snap_ping` and the setup check no longer return the signed-in person's email, username or internal ids, only a masked label and the member status.
- The undo preview now says where the item ends up ("back to daily budget 5").
- Change log and audit log storage moved behind a small storage layer (files by default; no change for the local server).

**Docs:** README, ARCHITECTURE, PRIVACY, SECURITY and CONTRIBUTING describe the hosted version honestly, including what it lacks.

## 0.9.10 (2026-11-21)
- The server now writes one line to the app's log saying which app connected and whether that app says it can show cards. It contains no account data. Use it to find out why a card does not appear.

## 0.9.9 (2026-11-21)

Fixes from an independent security audit of 0.9.6 (every finding was reproduced with a test first):
- **Forged login values (F2, high).** The local login listener accepts only a value shaped like a token, and writing a settings value with a line break or control character is refused, so a sealed value can no longer add lines such as `SNAP_HUMAN_APPROVAL=off` to the settings file.
- **Stale updates (F1, high).** After you answer the "ask before every change" question, the item is read again and nothing is sent if it changed meanwhile; an update is also refused when the item changed since the preview, so a rename can no longer re-enable a campaign you paused.
- **Campaign-level daily budgets (F3).** Enabling a campaign that has its own daily budget counts and limits that budget (against `SNAP_MAX_DAILY_BUDGET`, the per-call and the 24-hour limits). The first ad squad to deliver under such a campaign counts it too.
- **`snap_api_get` (F5):** `%2e%2e` and other encoded paths are refused. **Undo (F8):** a forced undo can no longer restore a daily budget above the ceiling when the item has no daily budget now. **Dynamic templates (F9):** one without an ad account is refused. **Ad schedule (F15):** naming only some days works, as documented.
- **`snap_connect` (F6):** marked destructive; once an ad account is set, read-only mode refuses to switch the account or login, and with human approval on the person is asked first.
- **Desktop extension (F7):** new optional setting "Ask me before every change"; the wording no longer says a person approves every change when that is off.
- **Link checker (F11):** connects to the address it checked (no second DNS lookup), still verifying the certificate for the real name; NAT64 addresses count as private. **Customer lists (F12):** an error about a missing column no longer repeats the file's header text. **Approval question (F14):** names are shown on one line, so a name cannot add fake lines.
- **Ids (F10):** pixel and audience ids given as arguments must belong to the ad account. **Dates (F16):** a plain end date includes that whole day; a refresh token that Snap rotates is saved.
- **Smaller:** report downloads are not saved when they redirect or exceed 200 MB; auto-strip never drops a field you chose (link, headline, budget, media); the approval store keeps 2000 previews; copying into an existing campaign shows the ad squads already in it.
- **Documented, not fixed:** the shared login's renew endpoint has no rate limit and the refresh token is a bearer secret; the 24-hour limit lives in one log file; see SECURITY.md "Known limits".

- **More interactive tools** (from an independent patch, reviewed and tested here). New read-only tools `snap_change_history` (a filterable timeline of changes with before and after values and Undo buttons) and `snap_setup_check` (a checklist of the login, account, pixel, profile, country, change log and safety settings, with how to fix each). `snap_campaign_board` takes `level` (campaigns or ad squads, with -20% and +20% budget buttons) and `days` (1-30). The budget advice shows as a card where you tick suggestions and apply them together; each one is previewed and uses its own approval token, and a warning in any preview stops the batch instead of applying it. Every preview now starts with `impact_line`, one sentence about the spending effect. Names are shown with `dir="auto"` so Arabic names read correctly; amounts use the account currency (three decimals for KWD, BHD, OMR, JOD). 78 tools became 80; the core set is 48.

## 0.9.8 (2026-11-21)

- **Fix: the Claude Desktop extension did not start after upgrading to 0.9.7.** 0.9.7 added a required setting (Tool set); an upgraded install has no saved value for it, and Desktop then reports "No MCP config found" and never starts the server. The setting is now optional, the extension passes `SNAP_TOOLSETS_DEFAULT=core`, and the server uses it when the Tool set is empty or was never saved. Tests start the server in every state of the setting and keep new extension settings optional.

## 0.9.7 (2026-11-21)

Three changes together: fewer tools (merged near-duplicates, a core tool set), interactive cards (MCP Apps), and the quality-audit fixes. Existing tool names keep working behind `SNAP_LEGACY_TOOLS=1`; see the entries below. The Claude Desktop extension now starts with the core tool set and changes allowed (see 0.9.5).

- **Interactive cards (MCP Apps).** New read-only tools `snap_dashboard` (spend, ROAS, purchases, pacing, 7/14/30-day switch) and `snap_campaign_board` (campaigns with Pause and Resume buttons), and a preview card for every tool that previews a change, with an Apply button. Cards are optional: apps without card support get the same answers as text and data. The buttons use the same previews, approval tokens, limits and read-only setting; the cards have no network access and show account names as plain text. 76 tools became 78, and both new tools are in the core set (now 46).

- **Core tool set.** `SNAP_TOOLSETS=core` shows 44 everyday tools (read, check, launch campaigns, undo, and every tool the playbooks use); it can be combined with groups (`core,reports`). The Claude Desktop extension now starts with `core`; type `all` in its Tool set field to see every tool.

- **Fewer tools (85 to 76).** Tools that did the same job are now one: `snap_set_status`, `snap_rename`, `snap_set_schedule`, `snap_exclude_segments` and `snap_set_daily_budget` take `id` for one item or `ids` (`adsquad_ids`) for up to 20, and `snap_report` takes `view` = table, daily, hourly, compare or audience. The old tools do the work as before (every limit, preview and approval is the same); only the names changed. The old names are hidden unless `SNAP_LEGACY_TOOLS=1`, and then work as deprecated aliases.

## 0.9.6 (2026-11-21)

From the quality audit of that version (an earlier report, since replaced by [docs/audit-0.11.0.md](docs/audit-0.11.0.md)). No tool was renamed or removed.

- Dates: wherever a tool takes `start_time`, `end_time` or the compare-window times, a plain `YYYY-MM-DD` now works (it means 00:00 that day in `SNAP_REPORT_UTC_OFFSET`); ISO date-times on the hour still work.
- Long answers: new `SNAP_MAX_RESPONSE_CHARS` (default 100000). A longer answer is cut with a note saying how to ask for less.
- The list tools declare an `outputSchema` (`items`, `returned`, `total_matching`, `has_more`, `next_offset`, `notes`).

- Errors: Snap HTTP errors now end with a plain "Fix:" sentence (re-run setup, ask an Admin, get the id from a list tool, wait N seconds).
- Descriptions: every parameter of every tool now has a description (where its id comes from, units, examples); 22 tools got a "use this / not that" pointer. A test keeps it at 100%.
- Lists: `snap_list_*` tools take `offset` and `response_format` (concise or detailed) and report `has_more` and `next_offset`. `snap_list_pixels`, `snap_list_catalogs` and `snap_list_product_sets` gained `limit`.
- Results that are objects are also returned as `structuredContent` next to the text; list answers are `{ items, returned, total_matching, has_more, next_offset }`.
- Ten read-only evaluation questions with known answers (`test/eval/questions.json`), run by the tests. README: examples, permissions, rate limits.

- Safety: `snap_set_frequency_cap`, `snap_set_ad_schedule`, `snap_set_placement` and `snap_claim_ad_code` are now marked destructive (they overwrite settings or use up a single-use code). New optional `SNAP_MEDIA_DIR`: when set, media and customer-list files must be inside that folder (symbolic links resolved).

## 0.9.5 (2026-11-17)

- **Claude Desktop extension starts with changes allowed** (Read-only is off by default) and a daily budget limit of 500. Every change is still previewed and needs approval, everything created starts paused, and the limit and the new budget warning apply. `npx ... setup` still starts read-only unless you choose otherwise.

- **Budget warning.** A preview that adds a daily budget unusually large for the account now shows a `budget_warning`: more than twice the largest running ad squad, more than half the limit when nothing is running, or above the optional `SNAP_WARN_DAILY_BUDGET`. It is a warning only; the limits still apply and nothing is blocked by it.

- README: a short section on how this project relates to Snap's own read-only Ads MCP server (use theirs to look, this one to launch and change campaigns, safely).

## 0.9.4 (2026-11-16)

- Claude Desktop extension: an icon, a link to the privacy page, and the corrected description (the shared login needs no OAuth app).

- `setup` asks less: a single ad account is chosen automatically, and one question ("use the safe defaults?", Enter = yes) replaces the budget, country and read-only questions. Answer n to get them back.
- README: a "Get started in 2 minutes" section at the top; the first section no longer says an OAuth app is required.

- Docs: PRIVACY.md and SECURITY.md name the default login service address and how to turn it off; the Claude Desktop extension description no longer says an OAuth app is required.

## 0.9.3 (2026-11-16)

- **Shared login is live.** The login service is deployed and the package uses it by default (`npx -y ads-mcp-for-snapchat setup`, choose 1). Verified on a real Snapchat login: login, account list, saving the access, renewing it through the service, and `verify` (20 of 24 checks ran; the rest need optional settings). Snap has not yet been asked to confirm a shared app for other advertisers; own-app setup still works.
- `setup` checks the name given for the server in Claude (letters, numbers, - and _) instead of passing a pasted command to Claude Code.

- Login service: the browser cookie that ties a login to the browser that started it is now sent after Snapchat's redirect in every browser (SameSite=None instead of Lax), and the error page says whether the link expired or the browser did not start the login.

- A GitHub Action builds the Claude Desktop file and creates the GitHub Release when a version tag is pushed.

## 0.9.2 (2026-11-15)

- README: the "Not built" list no longer names things that now exist (product sets, dynamic product creatives, other ad squad goals); "Verified live" now says what the real-account `verify` run covered and what is still only tested against a fake Snap; the shared login is marked as not available until a service is deployed.
- `snap_check_landing_pages`: a website that answers 401, 403 or 429 to the check (bot protection; found on a live shop) is listed apart as "could not check" and never counted as a broken link.
- `snap_audience_health`: audiences with nobody in them are flagged EMPTY (not TINY), counted by flag, and problems on audiences that an ACTIVE ad squad uses right now (for example a stale buyer list used for exclusion) are listed first.
- `verify`: a rate-limited public Ads Gallery is a skip, long upper-case error codes stay readable, percent-encoded link paths are decoded for display.
- `verify --details` lists the specifics behind each problem (broken links without their query strings, pixel issues, feed errors, audience problems, rejected ads' reasons, ad squad issue counts).

## 0.9.1 (2026-11-15)

Fixes from the first run of `verify` on a real ad account (19 of 24 checks passed; these are the other five and some rough edges). Mocked tests could not have found them.

- **Account-level numbers** (`snap_anomaly_check`, `snap_funnel`, `snap_report_hourly`, `snap_blended_roas`, `snap_portfolio_summary`): Snap's account-level stats only accept the `spend` field ("Only field 'spend' should be used when querying AdAccount stats"). Totals are now built from the per-campaign breakdown, the query the weekly report already used. Time series are merged from the same breakdown, then checked against Snap's own spend total; if the answer is not the whole account they are rebuilt from the active campaigns, and the answer states its coverage instead of showing silent zeros.
- **`snap_check_landing_pages`** timed out on a big account because it read every ad. It now reads only ACTIVE campaigns, their ACTIVE ad squads and those squads' ACTIVE ads, fetches only the creatives those ads use, and stops after about 40 seconds with a clear "partial" note rather than claiming everything is fine.
- `verify` reports the Conversions API test tools as skipped (needs `SNAP_CAPI_TOKEN`) when Snap does not accept the normal login there, instead of as a failure.
- **Conversions API test tools** (`snap_capi_*`): the token is now sent as Snap documents it (an `access_token` parameter). New optional setting `SNAP_CAPI_TOKEN` for a Conversions API token made in Ads Manager, used only for `tr.snapchat.com`. A refusal now says exactly what to do.
- `snap_audience_insights` explains an empty answer (targeting equal to the comparison). `snap_budget_advice` says how many ad squads were compared and why nothing is suggested. `snap_catalog_feed_status` judges staleness against each feed's own schedule and counts only real upload errors, not warnings. `verify` shows more detail, no longer times out on slow tools, and uses a narrowed targeting for the insights check.
- The GitHub repository is now `Usame794/snapchat-ads-mcp`; links in the package, the registry entry, the README and the login service pages use the new name.
- `verify` command: runs every read-only tool on your real account and prints what worked, what failed (with a short, tidy reason) and what was skipped. It only calls tools that declare themselves read-only and forces read-only mode; a test checks it sends nothing but GETs and the two read-only POSTs (audience size and insights).
- `broker/ASK-SNAP.md`: the message to send to Snap before announcing the shared login.

## 0.9.0 (2026-11-15)

- **Shared login (log in with Snapchat, no OAuth app).** `setup` offers it first; in Claude Desktop leave the Client ID and secret empty and ask Claude to connect: the browser finishes the login by itself, nothing is pasted. A small stateless login service (`broker/`, a Cloudflare Worker) holds one shared app's secret and nothing else. It stores no tokens, accounts or logs: at login it seals the refresh token to a key made on the person's own computer and redirects only to `http://127.0.0.1:<port>` (checked), and later it only swaps a refresh token for a 30-minute access token. Using your own Snapchat app still works exactly as before and always wins when its secret is present.
- The login is protected by a signed state (no storage), a cookie that ties it to the browser that started it, an expiry, a loopback-only redirect, a nonce-bound sealed token, and a listener on the computer that checks the Host header and accepts one callback only.
- New: `PRIVACY.md`, `broker/README.md` (how to deploy and what to check before announcing it), `SNAP_BROKER_URL`, `adsMcpBroker` in `package.json` (the default service address, empty until one is deployed).
- Not yet run against the real Snapchat login: the service is tested against a fake one. Follow `broker/README.md` step 5 before announcing it. ChatGPT support is not part of this: ChatGPT needs a hosted MCP server.

## Earlier notes (released without their own version)

- Docs: `SECURITY.md` now lists every outside address the server contacts and what is sent. New tests fail when a tool or a `SNAP_` setting is missing from the README, or when the code starts contacting an address that `SECURITY.md` does not list. `SNAP_HOME` was missing from the README and is now documented.

## 0.8.0 (2026-11-15)

Not yet verified on a live account (built from Snap's documentation and mocked tests).

- `snap_set_bid_strategy`: switch an ad squad between max bid and target cost with the bid for the new strategy, under the same bid limits as `snap_set_bid`. An ad squad on auto-bid can be given a cap this way. Switching TO auto-bid is deliberately not offered, and an undo can never restore auto-bid, because that would remove the bid cap.
- `snap_set_placement`: automatic, or custom positions (PUBLIC_STORIES_INSTREAM, INTERSTITIAL_CONTENT, INTERSTITIAL_SPOTLIGHT, INTERSTITIAL_USER, FEED, CAMERA, CHAT_FEED with Snap's CHAT_FEED rule). Refused on ad squads that use content inclusion or exclusion lists. Undo works when a placement was set before.
- `snap_portfolio_summary`: all your ad accounts side by side. The accounts are the settings files you list in `SNAP_PORTFOLIO_FILES`; the tool takes no arguments, so the AI app cannot choose files. Each account is read with its own credentials, only account-level numbers are returned, and currencies are never added together.
- Undo now validates the new editable fields (placement, caps, schedules, bid strategy) the same way it validates the old ones.
- This release also contains everything in 0.7.0, which is already on npm.

## 0.7.0 (2026-11-15)

Everything below is built from Snap's documentation and mocked tests and is not yet verified on a live account. New write tools are previewed, need approval, are audited and create things PAUSED; all other new tools only read.

**Catalog ads (Dynamic Product Ads)**
- `snap_create_product_set` (Snap's filter rules are checked before anything is sent), `snap_create_dynamic_template`, `snap_list_dynamic_templates`.
- `snap_create_campaign` takes `catalog_id`; `snap_create_adsquad` takes `product_set_id`, `dpa_mode` (retargeting / prospecting) and `audience_days`; `snap_create_creative` takes `creative_type: DYNAMIC_PRODUCT`; `snap_create_ad` creates the DYNAMIC ad and refuses a creative whose product set differs from the ad squad's. Catalogs and templates must belong to the ad account's organization / account.

**Checks**
- `snap_check_landing_pages`: opens each active ad's link once (https only, never private or link-local addresses, every redirect checked) and reports broken, slow, server-error, unreachable and non-https links, links that end on another site, and links missing parameters you name. It cannot see "out of stock" text inside a page that opens.
- `snap_anomaly_check`: the last full local day against the usual day: spend spike or drop, zero or falling purchases (possible broken pixel), ROAS drop, cost-per-purchase spike.
- `snap_blended_roas`: Snap's reported revenue against the revenue your store confirms.
- `snap_billing_check` (card expiry, daily limit vs budgets, credit left), `snap_unused_media`, `snap_audience_health`, `snap_funnel`, `snap_catalog_feed_status`.

**Intelligence**
- `snap_audience_insights`: who is in an audience compared with everyone in the same countries.
- `snap_competitor_ads`: a company's ads from Snap's public Ads Gallery (no login; nothing about your account is sent; ad text is cut and marked as untrusted).
- `snap_capi_status` and `snap_capi_test_event`: Conversions API TEST events only (email hashed locally, validate endpoint only). There is deliberately no tool that sends real conversion events.

**Controls and advice**
- `snap_set_frequency_cap` and `snap_set_ad_schedule` (undoable when a value existed before). Snap allows an ad schedule only on lifetime-budget ad squads, so it is refused on daily-budget ones with the reason.
- `snap_create_adsquad` takes `goal`: pixel goals (purchase, add to cart, page view, sign-up), traffic (SWIPES), awareness (IMPRESSIONS), video views. The default is unchanged.
- `snap_report_hourly`, `snap_creative_compare`, `snap_budget_advice` (suggested moves that net to zero and stay inside your limits, each naming the tool that applies it).
- Playbooks: Budget review, Tracking check, Competitor scan, Fix rejected ads; Weekly review and Launch checklist use the new checks.

**Other**
- `SNAP_TOOLSETS`: offer only some tool groups (setup, read, reports, checks, changes, create) to the AI app. A typo stops the server; a test fails when a new tool is missing from a group.
- Privacy fix: the audit log now removes emails and phone numbers from logged tool arguments (by key and inside text), as it already did for credentials.
- Not built, because Snap's documentation does not show a safe form: custom placement control, bid-strategy switching.

## 0.6.0 (2026-11-14)

- `snap_audience_size`: Snap's reach estimate before spending, for an existing ad squad or for targeting you are planning (same targeting rules as creating an ad squad), with a verdict: very small, small, OK or very broad. Nothing is created.
- `snap_spend_pacing`: each active ad squad's spend today vs its daily budget for the time of day (ahead, behind, not spending, budget nearly used, on track), month-to-date spend, the projected month and the most it could spend; with `monthly_budget`, over / under and the daily spend needed to land on it. Local days follow `SNAP_REPORT_UTC_OFFSET`.
- `snap_ad_preview`: a no-login preview link (90 days) and a Snapcode (7 days) for an ad or creative.
- Playbooks (MCP prompts): Weekly review, Launch checklist, Replace tired ads. They read and preview only.
- The three new tools are built from Snap's documentation and mocked tests; not yet verified on a live account.

## 0.5.0 (2026-11-14)

- Easy setup: `npx -y ads-mcp-for-snapchat setup` goes from nothing to a working server in one command. It asks for the Client ID and secret (the secret is hidden), opens the approval page, reads the code from the pasted address (checking it belongs to this attempt), lists the login's ad accounts to choose from, asks for the highest daily budget, main country and read-only mode, and adds the server to Claude Code (or prints the exact settings for other apps). Switching a file to another account clears the old account's pixel and brand profile.
- Claude Desktop extension (`.mcpb`, attached to each GitHub release): install with a double-click, enter the Client ID and secret in Claude Desktop's own settings screen, then connect from the chat.
- New tool `snap_connect`: connect an ad account from inside the chat (link, pasted address, account choice). The Client ID and secret come from the app's settings, never from the chat; the refresh token is saved to the settings file and never returned. It changes no ads, so it also works in read-only mode. A new account takes effect after restarting the app, as before.
- An optional Claude Desktop setting left empty is ignored instead of stopping the server.

## 0.4.1 (2026-11-14)

- Settings files: when a key appears twice, the last line now wins (as in dotenv), so a line added at the end, such as `SNAP_READ_ONLY=1`, takes effect. Saving a secret or token replaces every copy of that key, so an older duplicate can never win.
- Package and registry links point to the repository's real name, `Usame794/snapchat-ads-mcp` (0.4.0 linked to a name that does not exist).
- README: the second-account `claude mcp add` command had the server name after `-e`, which Claude Code rejects. Fixed, and it now starts the second account read-only with `-e SNAP_READ_ONLY=1`.

## 0.4.0 (2026-11-14)

- Install from npm: `npx -y ads-mcp-for-snapchat` starts the server. `init`, `where`, `save-secret`, `auth`, `check` and `weekly-report` replace `node scripts/...` for installed copies; `help` lists them.
- An installed copy keeps its settings, change log and exports in `~/.ads-mcp-for-snapchat` (or `SNAP_HOME`), never inside `node_modules`, so an update cannot erase them. A git checkout works exactly as before.
- `server.json` for the official MCP Registry (`io.github.Usame794/ads-mcp-for-snapchat`).
- Repository links point to `Usame794/snapchat-ads-mcp`.
- Verified live on a real account: a COLLECTION ad (paused).

## 0.3.2 (2026-11-14)

- Collection: product images are checked in the preview: they must be images, square (1:1) and at least 120x120 px. Snap refused 600x1000 images only at confirm time; now the preview says so before anything is sent. When Snap gives no size, the preview warns that the shape could not be checked.
- Collection: the preview lists the main Snap and every product image with its id and size, so what is approved is visible.
- Verified live on a real account: Collection creative (product tiles, product row, COLLECTION creative).

## 0.3.1 (2026-11-14)

- New read-only tool `snap_list_media`: the account's images and videos (READY by default), newest first, filtered by type and name, across every page. Finding a media id for a Story, Collection or Snap no longer needs the raw API tool.
- Verified live on a real account: Story creative and STORY ad (paused), and a SNAP_AD creative.

## 0.3.0 (2026-11-14)

Renamed to **Ads MCP for Snapchat** (package `ads-mcp-for-snapchat`), so the name does not read as Snap's own product. Tool names (`snap_*`) are unchanged.

### New ad formats
- `snap_create_story_creative`: Story Ads from 1-20 existing Snaps in a fixed order, with an optional tile for the Stories tab (PREVIEW + COMPOSITE creatives).
- `snap_create_collection_creative`: Collection Ads with 4-20 product tiles (creative elements, interaction zone, COLLECTION creative).
- `snap_create_creative` takes `creative_type: "SNAP_AD"` for a Snap with no link (image or video).
- `snap_create_ad` takes the ad type from the creative (REMOTE_WEBPAGE, SNAP_AD, STORY, COLLECTION) and refuses a mismatch.

### Fixes
- The call to action list now matches Snap's documented WEB_VIEW values; `BUY_NOW` and `VIEW_MORE`, which Snap does not accept for these creatives, were removed.

The new formats follow Snap's API reference and are covered by mocked tests; they have not yet been run against a live account.

## 0.2.1 (2026-11-14)

Fixes from a full code review, and a note on Snap's terms.

- `snap_undo` ignores list order and computed fields, so a targeting undo is no longer refused when Snap returns lists in another order.
- A damaged change log is reported instead of looking empty; `snap_undo` refuses rather than saying there is nothing to undo.
- The change log is parsed once per change of the file instead of once per item of a bulk edit; the in-memory copy keeps only the last 25 hours.
- Media uploads get a fresh token once on 401, like other requests.
- The weekly report names a missing `SNAP_AD_ACCOUNT_ID`.
- A confirm after the approval expired says "expired" instead of "unknown token".
- The async report download only follows a public https link.
- README: this is not Snap's official Ads MCP server; Snap's terms; which local files hold Snap data.

## 0.2.0 (2026-11-13)

First public release.

### Safety
- Every write is two steps: a preview returns a single-use approval token bound to the tool, ad account, arguments and target state. Stale, reused, expired or different requests are refused, and the refusal names the fields that changed. Fields Snap computes itself and list order are ignored.
- Absolute limits for daily budget, bid, lifetime budget, the budget one call may start, and everything added to an account in 24 hours. Budgets may rise at most 100% and bids 50% per step and per 24 hours. The limits apply to every path that can start or raise spending: set, bulk, create, copy, undo, enabling, and schedule changes that start delivery.
- Invalid safety settings stop the server at start-up instead of switching a limit off.
- Writes only touch the configured ad account. Ids are validated. Unknown arguments are refused.
- Every write records an intent before and a result after in the audit log; if the log cannot be written, the write does not run. Credentials are never logged; ad codes are masked.
- `SNAP_READ_ONLY=1` turns every write off. `SNAP_HUMAN_APPROVAL=elicit` asks the user directly through the MCP client.
- Deleting an audience that ACTIVE ad squads use is refused.

### Reliability and reports
- Deadline on every request; a write that fails in transit is never re-sent. A refused access token is replaced once.
- List tools read every page, take `name_contains`, and say when a list is cut.
- Reports compute totals from raw values, state their basis and attribution (optionally pinned), use the local day of the requested offset, and flag truncation. The health check reports unreadable stats as unknown.
- Changing countries keeps regional targeting of the countries that stay.

### Open source
- No hidden market defaults: `SNAP_DEFAULT_COUNTRY`, `SNAP_DEFAULT_PHONE_CODE`, `SNAP_REPORT_UTC_OFFSET`.
- Several ad accounts: one settings file per account (`SNAP_ENV_FILE`), each with its own credentials and change log.
- `save-secret.js` works on macOS, Windows and Linux, or with `--stdin`.
- Tool annotations (`readOnlyHint`, `destructiveHint`) for MCP clients.
- `zod` 4 and patched `hono` (npm audit clean). CI runs `npm audit` and the tests on Node 18, 20 and 22.

### Compatibility
- Writes need two calls (preview, then `confirm=true` with the `approval_token`).
- Default limits are conservative; set yours in `.env`. Limit changes apply after a restart.
- `countries` is required unless `SNAP_DEFAULT_COUNTRY` is set.

## 0.1.0
Initial version (private).
