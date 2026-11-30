> **A snapshot.** This audit was done on version 0.11.0 (2026-11-26). Tool counts, test numbers and some findings have changed since; see the [CHANGELOG](../CHANGELOG.md) for what was fixed afterwards. [Back to the README](../README.md)

# Audit report: Ads MCP for Snapchat 0.11.0

Audited commit: `f23870c` (main, after PR 99). Date: 2026-11-26. Auditor role: senior reviewer, read-only audit.
No source, configuration or dependency was changed. No commit, pull request or release was made. No live Snapchat data was written for this audit.
No secret values appear in this report.

---

## Status update (after release 0.11.4)

Everything below was written against commit `f23870c` (version 0.11.0). Since then the findings have been fixed and released, as 0.11.1 to 0.11.4. Nothing in this table has been re-tested against a live account.

| ID | Status | Released in |
|---|---|---|
| F-01 public profiles | Fixed (business API host). The profile permission is opt-in (`SNAP_PROFILE_SCOPE=1`); needs a live check | 0.11.1 |
| F-02 invoices | Fixed | 0.11.1 |
| F-03 transactions | Fixed; the amount unit is still to be confirmed on a real account | 0.11.1 |
| F-04, F-05 undocumented options | Removed | 0.11.1 |
| F-06 hosted approvals | Fixed in two steps. 0.11.3 added an approval page that the AI app cannot press (a signed browser cookie). 0.11.4 made it opt-in: by default the AI app's own permission prompt is the approval, and a person can ask for the page for spend-and-delete changes or for every change. **With the default, the only human check is the AI app's permission prompt**, so users must keep that prompt on | 0.11.3, 0.11.4 |
| F-07 token refresh | Fixed (one shared refresh; retries decided by the caller) | 0.11.2 |
| F-08 invoice PDF in answers | Fixed (dropped) | 0.11.1 |
| F-09 page size | Fixed (at least 50) | 0.11.1 |
| F-10 local files | Fixed (default folder `~/SnapAds`) | 0.11.2 |
| F-11 DNS check on upload links | Fixed (local version) | 0.11.4 |
| F-12 "private test" wording | Fixed in code; the GitHub About text must be changed by hand | 0.11.4 |
| F-13 smoke script prints a name | Fixed | 0.11.4 |
| F-14 git-only test | Fixed (skipped without `.git`) | 0.11.4 |
| O-2 hosted end-to-end in CI | Done | 0.11.4 |
| O-3 cancellation | Done (stop ends the call's requests) | 0.11.4 |
| O-4 stray changelog heading | Fixed | 0.11.4 |
| O-1 pin Actions to commit SHAs | **Not done** | |
| Q-1 to Q-6 | **Still open** (live checks, Snap, GitHub settings) | |

**Changes of direction after the audit, made by the maintainer's decision:** the hosted connector has **no spending caps** (each person decides the amounts), serves all 90 tools, and has no approval links by default. These are product choices, not defects. They make the permission prompt of the user's AI app the main safeguard on the hosted version. Everything created is still paused, every change is previewed first, and the audit log and undo remain.

**Added since the audit:** lead generation, App Install and Deep Link ads, Story and Collection ad squads, point-radius targeting, hosted customer-list upload (pasted values or a link; hashed in memory), a code of conduct and issue and pull request templates. These new ad types are built from Snap's reference and mocked tests and have **not been run on a live account**.

---

## A. Executive verdict

**Ready after specific fixes**, within the verified scope (local stdio server and hosted Cloudflare connector, read and write tools against mocks, reads against one real account).

The core is solid. All 535 tests pass. The safety layer (preview, approval token, ownership checks, money limits, paused-by-default, undo) works as designed in mocks and in the stdio smoke test. Dependencies have no known vulnerabilities. No secrets are in git history.

Release blockers are not security holes. They are **wrong answers that look like right answers**: several 0.11.0 read tools call endpoints or parse fields that don't match Snap's published API. Users get "could not read", empty amounts, or a misleading fallback, and the tool presents these as normal. Fix the five API-mismatch items (F-01 to F-05) and the incorrect billing note before promoting 0.11.0's money and profile features. The hosted approval model (F-06) should be documented prominently or hardened before opening the connector to more users.

---

## B. Scope and evidence

| Area | In scope | How it was examined |
|---|---|---|
| Source (`src/`, `remote/`, `broker/`, `scripts/`) | Yes | Read and grep at `f23870c`; targeted diagnostic scripts run from a scratch location and deleted |
| Tests | Yes | `npm ci` + `npm test` in a clean `git archive` copy and in the checkout |
| Dependencies | Yes | `npm audit --omit=dev` (root) and `npm audit` (`remote/`) |
| MCP protocol behaviour | Yes | Stdio smoke client: initialize, list tools, resources and prompts, refused write |
| Hosted worker | Yes | `remote/e2e.mjs` (workerd) in the clean copy |
| Snap API conformance | Yes | Compared against downloaded official docs at `developers.snap.com/marketing-api` |
| Git history secrets | Yes | Pattern scan of all commits for tokens, keys and real IDs |
| GitHub repo, CI, release | Partly | Public metadata, workflow files and CI run status; branch protection and settings not visible |
| Live Snapchat writes | **No** | Forbidden by the audit rules; earlier live tests are noted but not re-run |
| ChatGPT client | **No** | No ChatGPT access; the README steps are untested |

---

## C. MCP tool matrix

87 tools in total: 62 in `core`, 24 in `lite`, 87 in `all`. The hosted connector serves `core` with compact descriptions.

Effect classes: **read-only**; **write** (preview, then an approval token, then apply); **local side effect** (writes local state such as config or the audit log, not Snap).
"Live read" means it was run against a real account during this release cycle, by the owner or by me, before this audit. It was not re-run during the audit. Every tool also runs through the no-crash sweep in `test/no-crash-sweep.test.js` with the real client and a mocked fetch.

| Tool | Description (shortened) | Effect | Toolsets | Verification |
|---|---|---|---|---|
| `snap_ping` | Check the Snap credentials work, show who is authorized, and show th… | read-only | setup,core,lite | Live read (this release cycle) + mocks |
| `snap_connect` | Connect this server to a Snapchat ad account, from inside the chat.… | local side effect | setup,core,lite | Mocks + no-crash sweep |
| `snap_list_campaigns` | List campaigns in an ad account (read-only). | read-only | read,core,lite | Live read (this release cycle) + mocks |
| `snap_list_adsquads` | List ad squads for a campaign, or for the whole ad account when only… | read-only | read,core,lite | Mocks + no-crash sweep |
| `snap_list_ads` | List ads in an ad squad (read-only). | read-only | read,core | Mocks + no-crash sweep |
| `snap_get_entity` | Get one campaign, ad squad or ad in full, including targeting (read-… | read-only | read,core,lite | Mocks + no-crash sweep |
| `snap_get_stats` | Stats for one campaign, ad squad or ad over a window (read-only). | read-only | reports,core | Mocks + no-crash sweep |
| `snap_list_creatives` | List creatives in an ad account (read-only), so you can see what can… | read-only | read,core | Mocks + no-crash sweep |
| `snap_list_media` | List the images and videos in the ad account (read-only), newest fir… | read-only | read,core | Mocks + no-crash sweep |
| `snap_get_media` | Get a media asset and its processing status (read-only). | read-only | read | Mocks + no-crash sweep |
| `snap_api_get` | Read-only GET against the Snap Marketing API for anything without a… | read-only | read | Mocks + no-crash sweep |
| `snap_list_segments` | List audience segments (customer lists, pixel, engagement, lookalike… | read-only | read,core | Mocks + no-crash sweep |
| `snap_list_pixels` | List the Snap pixels of the ad account (read-only). | read-only | read | Mocks + no-crash sweep |
| `snap_list_catalogs` | List product catalogs of the organization (read-only). | read-only | read,core | Mocks + no-crash sweep |
| `snap_list_product_sets` | List product sets of a catalog (read-only). | read-only | read,core | Mocks + no-crash sweep |
| `snap_list_dynamic_templates` | List the ad account's dynamic templates (how products are laid out i… | read-only | read,core | Mocks + no-crash sweep |
| `snap_create_product_set` | Create a product set in a catalog: a group of products chosen by a f… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_create_dynamic_template` | Create a dynamic template: the layout and the (up to two) text field… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_targeting_options` | Look up targeting ids (read-only): interests (lifestyle, shopper, vi… | read-only | read,core | Mocks + no-crash sweep |
| `snap_health_check` | Audit every ACTIVE campaign's ACTIVE ad squads (read-only): no buyer… | read-only | checks,core,lite | Mocks + no-crash sweep |
| `snap_audience_size` | Snap's estimate of how many people a targeting can reach, BEFORE spe… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_spend_pacing` | Is spend on track? | read-only | reports,core,lite | Live read (this release cycle) + mocks |
| `snap_ad_preview` | A link to see how an ad looks on a phone, before turning it on (read… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_check_landing_pages` | Check that the web pages your ACTIVE ads send people to actually ope… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_anomaly_check` | Did something change sharply yesterday? | read-only | checks,core,lite | Mocks + no-crash sweep |
| `snap_blended_roas` | Compare Snap's reported revenue with the revenue your store confirms… | read-only | reports,core | Mocks + no-crash sweep |
| `snap_audience_insights` | Who is in an audience? | read-only | checks | Mocks + no-crash sweep |
| `snap_competitor_ads` | Look up the ads a company runs on Snapchat, from Snap's public Ads G… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_capi_status` | Conversions API test events (read-only): how many test events Snap r… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_capi_test_event` | Send ONE test event to Snap's Conversions API validate endpoint, to… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_creative_compare` | Which ads win? | read-only | reports | Mocks + no-crash sweep |
| `snap_budget_advice` | Where could budget move? | read-only | checks,core,lite | Mocks + no-crash sweep |
| `snap_billing_check` | Will ads keep running? | read-only | checks,core | Live read (this release cycle) + mocks |
| `snap_list_profiles` | Which public profiles can this login use? | read-only | checks,core | Live read (this release cycle) + mocks |
| `snap_account_details` | More lists from the ad account and its organization (read-only): inv… | read-only | checks,core | Live read (this release cycle) + mocks |
| `snap_account_admin` | Who and what is behind this ad account? | read-only | checks,core | Live read (this release cycle) + mocks |
| `snap_unused_media` | Which uploaded images and videos does no creative use? | read-only | checks | Mocks + no-crash sweep |
| `snap_audience_health` | Audience problems (read-only): segments that are not targetable, too… | read-only | checks | Mocks + no-crash sweep |
| `snap_funnel` | Where do people drop off? | read-only | reports | Mocks + no-crash sweep |
| `snap_catalog_feed_status` | Are the product feeds loading? | read-only | checks,core | Mocks + no-crash sweep |
| `snap_portfolio_summary` | All your ad accounts side by side (read-only): for each account yest… | read-only | reports | Mocks + no-crash sweep |
| `snap_review_issues` | Ads that are rejected or pending review, with Snap's reasons (read-o… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_delivery_check` | Why is an ad squad not spending? | read-only | checks,core,lite | Live read (this release cycle) + mocks |
| `snap_start_here` | Start here when someone has just connected, or asks what this can do… | read-only | setup,core,lite | Live read (this release cycle) + mocks |
| `snap_find` | Find campaigns, ad squads or ads by (part of) their name and get the… | read-only | read,core,lite | Live read (this release cycle) + mocks |
| `snap_pixel_health` | Pixel signal readiness and event-quality recommendations, highest pr… | read-only | checks,core | Mocks + no-crash sweep |
| `snap_report_async_start` | Start a large CSV report (no size limit, unlike the synchronous repo… | read-only | reports | Mocks + no-crash sweep |
| `snap_report_async_status` | Status of an async report (STARTED, RUNNING, COMPLETED) (read-only). | read-only | reports | Mocks + no-crash sweep |
| `snap_report_async_download` | Download a COMPLETED async report as a CSV into this project's expor… | local side effect | reports | Mocks + no-crash sweep |
| `snap_creative_fatigue` | Which ads are tired? | read-only | checks,core | Mocks + no-crash sweep |
| `snap_change_log` | Show the most recent changes and audit events this server recorded.… | read-only | setup,core | Mocks + no-crash sweep |
| `snap_copy_campaign` | Copy a campaign with its ad squads (and optionally ads) into a NEW c… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_clone_ad` | Clone an existing ad (same creative) into other ad squads. Use to pu… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_claim_ad_code` | Claim a creator's ad code (adcode_<uuid>) into the ad account. | write, destructive (preview+token) | create | Mocks + no-crash sweep |
| `snap_create_creative` | Create a creative from a READY image or video: WEB_VIEW (default; sw… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_create_ad` | Create an ad from an existing creative inside an ad squad. | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_create_story_creative` | Create a Story Ad creative: 1-20 existing creatives (SNAP_AD, WEB_VI… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_create_collection_creative` | Create a Collection Ad creative: a main image or video plus 4-20 pro… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_influencer_ad` | Full influencer flow in one step: claim a creator ad code, wait for… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_set_bid` | Set the max bid (account currency) on an ad squad that uses a max bi… | write, destructive (preview+token) | changes,core,lite | Mocks + no-crash sweep |
| `snap_set_frequency_cap` | Limit how often one person sees an ad squad's ads: at most `count` i… | write, destructive (preview+token) | changes | Mocks + no-crash sweep |
| `snap_set_ad_schedule` | Choose which hours of which days an ad squad's ads run (hours 0-23 i… | write, destructive (preview+token) | changes | Mocks + no-crash sweep |
| `snap_set_bid_strategy` | Switch an ad squad between max bid (LOWEST_COST_WITH_MAX_BID) and ta… | write, destructive (preview+token) | changes | Mocks + no-crash sweep |
| `snap_set_placement` | Choose where on Snapchat an ad squad's ads may appear: automatic (ev… | write, destructive (preview+token) | changes | Mocks + no-crash sweep |
| `snap_copy_adsquad` | Copy one ad squad (optionally with its ads) into a target campaign.… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_create_campaign` | Create a new, empty campaign (always PAUSED, starting shortly after… | write (preview+token) | create,core,lite | Mocks + no-crash sweep |
| `snap_upload_media_from_url` | Upload a picture (JPEG or PNG) or a video (MP4 or MOV) from a public… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_upload_media` | Upload a local video (.mp4/.mov) or image (.jpg/.png), up to 1 GB (f… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_create_adsquad` | Create a new ad squad from a few choices (a web squad with a max bid… | write (preview+token) | create,core,lite | Mocks + no-crash sweep |
| `snap_set_targeting` | Change an ad squad's targeting: countries, age, gender, interests, d… | write, destructive (preview+token) | changes,core | Mocks + no-crash sweep |
| `snap_create_lookalike` | Create a lookalike audience from a first-party (customer list) seed… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_influencer_batch` | Influencer flow for up to 10 ad codes into one ad squad: for each, c… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_clone_creative` | Duplicate a creative with a new name and optionally a new headline,… | write (preview+token) | create,core | Mocks + no-crash sweep |
| `snap_undo` | Revert one of the changes this server applied (budget, bid, status,… | write, destructive (preview+token) | changes,core,lite | Mocks + no-crash sweep |
| `snap_create_pixel_audience` | Create an audience of people who fired pixel events (e.g. | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_upload_customer_list` | Create a customer-list audience from a local CSV of emails or phone… | write (preview+token) | create | Mocks + no-crash sweep |
| `snap_delete` | Permanently delete a campaign, ad squad, ad or audience. Use only fo… | write, destructive (preview+token) | changes,core | Mocks + no-crash sweep |
| `snap_dashboard` | Account dashboard (read-only): spend, ROAS, purchases, cost per purc… | read-only | reports,core,lite | Live read (this release cycle) + mocks |
| `snap_campaign_board` | Campaign board (read-only): every campaign with its status, last 7 d… | read-only | read,core,lite | Live read (this release cycle) + mocks |
| `snap_change_history` | What changed (read-only): the changes made through this server, newe… | read-only | setup,core,lite | Mocks + no-crash sweep |
| `snap_setup_check` | Is everything set up? | read-only | setup,core,lite | Mocks + no-crash sweep |
| `snap_set_status` | Pause (PAUSED) or enable (ACTIVE) a campaign, ad squad or ad. | write, destructive (preview+token) | changes,core,lite | Mocks + no-crash sweep |
| `snap_rename` | Rename a campaign, ad squad or ad. Use to rename one campaign, ad sq… | write, destructive (preview+token) | changes,core,lite | Mocks + no-crash sweep |
| `snap_set_schedule` | Set start_time and/or end_time (ISO with offset) on a campaign or ad… | write, destructive (preview+token) | changes,core | Mocks + no-crash sweep |
| `snap_exclude_segments` | Add audience segments (e.g. Use to keep chosen audiences (for exampl… | write, destructive (preview+token) | changes,core | Mocks + no-crash sweep |
| `snap_set_daily_budget` | Set the daily budget (in account currency, e.g. Use to change one ca… | write, destructive (preview+token) | changes,core,lite | Mocks + no-crash sweep |
| `snap_report` | Performance reports (read-only). | read-only | reports,core,lite | Mocks + no-crash sweep |

---

## D. Findings

Severity: Critical / High / Medium / Low / Info. Confidence: Confirmed (reproduced or read directly against the docs) / Likely / Possible.

### D1. Confirmed defects

#### F-01 Public profiles: wrong host and missing OAuth scope
- **Category:** API conformance. **Severity:** High. **Confidence:** Confirmed against the docs. Live 404s were observed earlier.
- **Where:**
  - `src/profiles.js:9-10`: the four paths are requested on the Ads API host.
  - `remote/snap-identity.js:32`, `src/oauth.js:17` and `broker/worker.js:81`: these request only `scope: "snapchat-marketing-api"`.
- **Evidence:** Snap documents the Public Profile API at `GET https://businessapi.snapchat.com/v1/organizations/{organization_id}/public_profiles`. It requires the `snapchat-profile-api` scope. Both live calls returned 404 in this release cycle. Only the creatives fallback (`src/profiles.js:22-32`) produced results.
- **Impact:** `snap_list_profiles` never returns profile names. The fallback returns IDs only, and only for profiles already used by creatives. A new account with no creatives gets no profile, so `snap_create_creative`, which needs a profile, is blocked. The fallback's message, "Snapchat offers no profile list to this login", is inaccurate.
- **Fix:**
  - Call `businessapi.snapchat.com/v1/organizations/{org}/public_profiles`.
  - Add `snapchat-profile-api` to the three authorize URLs.
  - Keep the creatives fallback for logins without the scope, and reword its message ("profile list needs the profile scope; reconnect to grant it").
- **Verify:** a mocked test that asserts the host and path. Then, after reconnecting, one live `snap_list_profiles` should return names.

#### F-02 Invoices: amount and number not read, and the billing note is wrong
- **Category:** Correctness / data. **Severity:** High (money shown wrong). **Confidence:** Confirmed by a diagnostic run with a documented invoice shape.
- **Where:**
  - `src/hygiene.js:54`: amount keys `total, total_amount, amount_due, amount, balance`.
  - `src/hygiene.js:55`: number keys `invoice_number, number, id`.
  - `src/hygiene.js:96` and `src/hygiene.js:103`: the note "Invoices belong to the billing center and can cover several ad accounts".
  - `src/details.js:50`: the invoices paths.
- **Evidence:**
  - Snap's invoice object carries `amount_cent` (cents), `document_number`, `invoice_id`, `invoice_status` (COLLECTED, SENT_FOR_COLLECTION), `due_date` and `ad_account_id`. It is listed under `GET /v1/adaccounts/{ad_account_id}/invoices`.
  - With that shape, `judgeInvoices` returned `amount: null`, an unpaid total of 0 and "(no number)".
  - I repeated the billing-center claim to the owner earlier in this project. The docs contradict it.
- **Impact:** an overdue invoice is detected but shows no amount, and the unpaid total reads 0. The note misleads users about which account an invoice belongs to.
- **Fix:**
  - Read `amount_cent / 100`, then the existing keys.
  - Read `document_number` and `invoice_id` before `id`.
  - Map `invoice_status` values explicitly.
  - Replace both notes with "Invoices are listed per ad account."
  - Drop `invoice_content` (a base64 PDF) from rows; see F-08.
- **Verify:** a unit test with the documented invoice JSON that asserts the amount in currency units, the number and the status.

#### F-03 Transactions: amounts silently dropped
- **Category:** Correctness. **Severity:** Medium. **Confidence:** Confirmed by diagnostic.
- **Where:** `src/details.js:23`. `tidyRow` skips every nested non-array object. The transactions paths are at `src/details.js:51`.
- **Evidence:** Snap's transaction `total_amount` is an object `{amount, currency_type}`, so `tidyRow` drops it and the row has no amount.
- **Impact:** `snap_account_details what=transactions` lists payments without amounts.
- **Fix:** before the generic skip, flatten known money objects (`{amount, currency_type}` → `amount`, `currency`).
- **Verify:** a unit test with the documented transaction JSON.

#### F-04 `leads_summary` calls endpoints Snap does not document
- **Category:** API conformance. **Severity:** Medium. **Confidence:** Confirmed against the docs. Not checked live.
- **Where:** `src/details.js:53` (`/adaccounts/{id}/leads_report`, `/adaccounts/{id}/leads`).
- **Evidence:** the Marketing API docs list lead generation forms (`/adaccounts/{id}/lead_generation_forms`) but no leads list or leads report GET. Leads are delivered through lead-gen integrations.
- **Impact:** the option is advertised but always ends in "could not read".
- **Fix:** remove `leads_summary`, or replace it with a count from the conversion stats Snap does document (for example lead-type conversion metrics in stats). Document that lead contact details come through Snap's integrations.
- **Verify:** the tool list no longer offers the option, or a mocked stats call returns the count.

#### F-05 `sponsored_content` uses paths Snap does not document
- **Category:** API conformance. **Severity:** Low. **Confidence:** Confirmed against the docs.
- **Where:** `src/details.js:59`.
- **Evidence:** Snap documents sponsored content only under the Ads Library (`/ads_library/sponsored_content`), which `snap_competitor_ads` already uses.
- **Impact:** the option always fails.
- **Fix:** remove it, or point users to `snap_competitor_ads`.
- **Verify:** a test that the option is gone or redirects.

#### F-06 The approval token is visible to the model; hosted writes depend on the AI client's own confirmation
- **Category:** Security (design). **Severity:** Medium on hosted, Low locally. **Confidence:** Confirmed by design reading. Documented in the README.
- **Where:**
  - `src/tools.js:115` (the TWO_STEP text: the preview returns the token to the model).
  - `src/approval.js:87-97` (checks).
  - `README.md:142` ("What the approval token is not").
- **Evidence:** the token is bound to the tool, account, parameters and state, and it is single use. That stops accidental or changed replays. It doesn't prove a human said yes. `SNAP_HUMAN_APPROVAL=elicit` needs client elicitation, which hosted clients don't provide.
- **Impact:** a model that has been prompt-injected, for example by ad names, landing-page text or competitor ad copy read through the tools, could preview and apply a change in one turn. The client's tool-permission prompt is the only human gate. Money limits and paused-by-default cap the damage.
- **Fix (options):**
  - (a) Default the hosted connector to `HOSTED_READ_ONLY` and let users opt in to writes.
  - (b) Add an out-of-band confirm: a link on the worker's own domain that the user clicks to release the token.
  - (c) At minimum, state this limit on the consent page and in the hosted README section.
- **Verify:** an e2e check that a hosted write without out-of-band confirmation is refused (for b), or that read-only mode is the default (for a).

#### F-07 Token refresh: concurrent refreshes, and the token POST is retried
- **Category:** Reliability. **Severity:** Medium. **Confidence:** Confirmed by diagnostic. Five concurrent requests with an expired token caused five refresh calls.
- **Where:** `src/snap.js:188`, where `const safe = method === "GET" || String(url).includes("access_token")`. Refresh is at about `src/snap.js:234-257`.
- **Evidence:**
  - There's no in-flight refresh promise, so parallel tool work (dashboards fan out) refreshes once per request.
  - Snap returns a new `refresh_token` on refresh. If Snap rotates and revokes the old one, all but one of the stored tokens can become invalid, and hosted keeps one sealed token per user.
  - The `includes("access_token")` test makes the token POST, and any Conversions API test POST that carries `access_token` in its query (`src/snap.js:167`), count as retry-safe on 5xx.
- **Impact:** possible random sign-outs ("reconnect") on busy accounts, plus a duplicate test event on a 5xx retry.
- **Fix:**
  - Share one refresh promise (`this.refreshing ??= doRefresh().finally(...)`).
  - Decide retry safety from an explicit flag rather than a URL substring.
- **Verify:** a unit test where five parallel requests produce one refresh, plus one that asserts the CAPI POST is not retried on 503.
- **Note:** writes to the Ads API failing in transit are correctly *not* retried (verified: 1 attempt, "OUTCOME UNKNOWN" message).

#### F-08 Possible very large output from `invoice_content`
- **Category:** Robustness / tokens. **Severity:** Low. **Confidence:** Likely. The field is documented; it wasn't observed live.
- **Where:** `src/details.js:19-28` (`tidyRow` keeps strings).
- **Impact:** a base64 PDF per invoice row could produce a huge tool result and exhaust the client's context.
- **Fix:** drop `invoice_content` and cap string length in `tidyRow`.
- **Verify:** a unit test with a 1 MB string.

#### F-09 Page size can go below Snap's minimum
- **Category:** API conformance. **Severity:** Low. **Confidence:** Likely. Snap's docs give a 50–1000 range; the behaviour under 50 wasn't tested live.
- **Where:** `src/details.js:82` (`Math.min(Math.max(limit, 1), 200)`).
- **Fix:** request `Math.max(limit, 50)` and trim client-side.
- **Verify:** a mocked test asserting `limit=50` is sent when the user asks for 10.

#### F-10 Local file reads aren't confined by default
- **Category:** Security. **Severity:** Medium (local only). **Confidence:** Confirmed.
- **Where:**
  - `src/media-dir.js:1` (the opt-in allow-list).
  - `src/policy.js:71-74`.
  - `manifest.json:35` (the extension `env` doesn't set or offer `SNAP_MEDIA_DIR`).
- **Impact:** if a prompt-injected model calls `snap_upload_media` or `snap_upload_customer_list` with a path, any readable file of an allowed type can be uploaded to the user's Snap account. This still needs an approval token (F-06), so it is not silent.
- **Fix:** default `SNAP_MEDIA_DIR` to a dedicated folder (for example `~/SnapAds`) and expose it as a `user_config` directory in `manifest.json`.
- **Verify:** a test that the default rejects a path outside the folder.

#### F-11 URL upload check doesn't resolve DNS (local)
- **Category:** Security (SSRF). **Severity:** Low. **Confidence:** Confirmed by reading `src/media-url.js:18`. The check is hostname- and IP-literal-based.
- **Impact:** locally, a public name that resolves to a private address passes the check. Hosted Workers can't reach private networks, so hosted is not affected.
- **Fix:** in Node, resolve with `dns.lookup` (all addresses) and reject private, loopback and link-local results before fetching, including at each redirect hop.
- **Verify:** a test with a stubbed resolver.

#### F-12 Stale "private test" wording and outdated descriptions
- **Category:** Docs / trust. **Severity:** Low. **Confidence:** Confirmed.
- **Where:**
  - `remote/worker.js:1-2`: "private test"; "'*' would allow everyone; not for now".
  - `remote/auth.js:97`: "This service is a private test" on the not-approved page, which real users see.
  - `package.json:4`: "Unofficial local MCP server", though it is now local and hosted.
  - The GitHub About description says the same.
- **Fix:** see section G for wording.

#### F-13 The smoke script prints the account display name
- **Category:** Privacy. **Severity:** Low. **Confidence:** Confirmed.
- **Where:** `scripts/smoke.js:17`.
- **Impact:** if a user pastes the output into an issue, it exposes their name.
- **Fix:** print `member_status` and "name hidden", or mask the name.

#### F-14 One test needs a git checkout
- **Category:** Test hygiene. **Severity:** Info. **Confidence:** Confirmed.
- **Where:** `test/multi-account.test.js:94-96` (`git check-ignore`).
- **Impact:** it fails when tests are run from a tarball or `git archive` copy (534 of 535 pass there).
- **Fix:** skip the test when `.git` is absent.

### D2. Open questions (need the owner or a live check)

| ID | Question | Why it matters |
|---|---|---|
| Q-1 | Does Snap invalidate the old refresh token after a refresh? | Decides whether F-07 causes real sign-outs or only extra calls. |
| Q-2 | Is open dynamic client registration (`remote/worker.js:47`) intended for all clients? The consent page shows the client's self-chosen name (`remote/auth.js:42`). | A phishing client can name itself "Claude". The redirect host shown on the page is the real defence. |
| Q-3 | At the paid-plan cap (900 Snap requests per call; `remote/limits.js`) and Snap's 10 requests a second per token, do long calls hit 429 or client timeouts? | Large-account reliability. |
| Q-4 | Is the DST fix correct live across a real clock change? | Only verified in unit tests. |
| Q-5 | Do the ChatGPT connector steps in the README work? | Untested; the README says so. |
| Q-6 | Are branch protection and required checks enabled on `main`? | Not visible to this audit. |

### D3. Optional improvements

- O-1: Pin GitHub Actions to commit SHAs (`.github/workflows/test.yml:10-11`, `.github/workflows/release.yml:13-14`).
- O-2: Run `remote/e2e.mjs` in CI. It needs workerd and takes a few seconds; it is not in any workflow today.
- O-3: Connect MCP cancellation to fetch `AbortSignal`, so long reports stop when the user cancels.
- O-4: Remove the stray old "## Unreleased" heading in `CHANGELOG.md` (it isn't among the top headings; search for it).
- O-5: Add a `SECURITY.md` with a private reporting route.
- O-6: The owner's personal email appears as the commit author in history. That's normal for git, but the owner may prefer a GitHub noreply address for future commits.

---

## E. Verification results

| Check | Command / method | Result |
|---|---|---|
| Clean install | `npm ci` from the lockfile | Pass (95 packages) |
| Unit and integration tests (checkout) | `npm test` | **535 / 535 pass** |
| Tests (clean `git archive` copy) | `npm test` | 534 / 535. The one failure is F-14, an environment issue. |
| Dependency audit (root) | `npm audit --omit=dev` | 0 vulnerabilities |
| Dependency audit (hosted) | `npm audit` in `remote/` | 0 vulnerabilities |
| Stdio protocol smoke | Scratch client over stdio | Protocol 2025-06-18; server 0.11.0; 87 tools, 7 resources, 7 prompts; 0 stray stdout lines; a `confirm=true` write without a token is refused |
| Hosted end-to-end | `node remote/e2e.mjs` (workerd) | **52 / 52 pass** |
| Concurrent token refresh | Diagnostic with mocked fetch | 5 parallel requests → 5 refreshes (F-07 confirmed) |
| Write retry on network failure | Diagnostic with mocked fetch | 1 attempt, "OUTCOME UNKNOWN" (correct) |
| Invoice parsing with the documented shape | Diagnostic | Amount null, number missing (F-02 confirmed) |
| Transaction parsing with the documented shape | Diagnostic | Amount dropped (F-03 confirmed) |
| Secret scan of history | Pattern scan of all commits | No real tokens, keys or account IDs; test fixtures only |
| Snap API conformance | Docs comparison | F-01, F-02, F-04, F-05 and F-09 mismatches |
| Live reads | Earlier in this release cycle (not re-run) | 12 read tools worked on a real account (matrix column) |
| Live writes | **Not run** (audit rules) | Earlier sessions used paused throwaway objects with undo; not repeated |
| ChatGPT, GitHub settings | Not possible | Unverified |

All diagnostic scripts ran against mocks and were deleted afterwards. No repository file was changed.

---

## F. Remediation plan

### Blockers (before promoting 0.11.0's money and profile features)
1. **F-02 invoices.** Accept when a test with the documented invoice JSON shows the amount in currency units, the document number and the status, and the billing note says invoices are per ad account.
2. **F-03 transactions.** Accept when a test with the documented JSON shows the amount and currency.
3. **F-01 profiles.** Accept when a mocked test asserts the businessapi host, the authorize URLs include `snapchat-profile-api`, and after reconnecting, a live list returns names.
4. **F-04 and F-05.** Accept when the options are removed or rerouted and no advertised option targets an undocumented path.

### Follow-ups (next release)
5. **F-07.** Accept when a test of 5 parallel requests shows 1 refresh, and a CAPI POST isn't retried on 503.
6. **F-06.** Accept when the hosted default or consent text is decided and implemented, with an e2e check.
7. **F-10.** Accept when the default media folder is enforced and the manifest exposes it.
8. **F-12.** Accept when no "private test" text remains (`grep -rn "private test" remote/` is empty) and the descriptions are updated.
9. **F-08 and F-09.** Accept when unit tests pass for the string cap and the minimum page size.

### Optional
10. F-11, F-13, F-14, O-1 to O-6. Accept each through its listed verify step.

---

## G. GitHub improvements (ready to use)

**About description:**
> Ads MCP for Snapchat: an MCP server for the Snapchat Marketing API. Use it hosted (no install) or locally. Reports, audits and safe changes: every write is previewed, new things start paused, and money limits apply. Unofficial.

**Topics to add:** `snapchat-marketing-api`, `ads-automation`, `cloudflare-workers`, `oauth`.

**`package.json` description:**
> Unofficial MCP server for the Snapchat Marketing API, local or hosted: reports, audits and previewed, paused-by-default changes to campaigns, ad squads and ads.

**Not-approved page (`remote/auth.js:97`):**
> Access isn't enabled for this Snapchat login yet. If you think it should be, send the owner this code: `{code}`.

**README addition under the hosted section:**
> **About approvals on the hosted connector.** Changes are previewed first and need a second call to apply. That second call is made by your AI app, so the real "yes" is your AI app's permission prompt. Keep tool approval prompts on for write tools, or use the connector in read-only mode.

**`SECURITY.md`:**
> Please report security issues privately through GitHub's "Report a vulnerability" (Security tab), not in public issues. Don't include tokens or account IDs. We aim to reply within 7 days.

**Issue template note:**
> Before pasting output, remove names, emails, ad account IDs and anything from your `.env`.
