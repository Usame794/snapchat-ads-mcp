# Tools, ad formats and playbooks

[Back to the README](../README.md)

## Tools
The full table of all 96 tools is in the [README](../README.md#what-it-can-do-all-96-tools), grouped by purpose.

## Ad formats
- **Campaign budget**: `snap_create_campaign` with `daily_budget` and `goal` gives the campaign one budget that Snap spreads over its ad squads (Snap's Smart Budgets, like CBO). Ad squads in it take no `daily_budget`; they use the campaign's goal and bid strategy. Not available for catalog campaigns.
- **App goals**: `APP_PURCHASE`, `APP_REENGAGE_OPEN` and `APP_REENGAGE_PURCHASE` need `snap_app_id` (the Snap App ID from Ads Manager, Business Details). Re-engagement reaches people who have the app (`app_install_state`, default INSTALLED) and uses Deep Link, Collection or Story ads. A catalog ad squad can use an app goal with `snap_app_id` in place of a pixel.
- **Goals**: `snap_create_adsquad` takes `goal`: purchase, add to cart, page view or sign-up (need a pixel), traffic (SWIPES), awareness (IMPRESSIONS), video views, landing page views, story opens, app installs (`APP_INSTALLS`) and lead form submissions (`LEAD_FORM_SUBMISSIONS`). It also takes `ad_type` (REMOTE_WEBPAGE, SNAP_AD, STORY, COLLECTION, APP_INSTALL, DEEP_LINK or LEAD_GENERATION): a Story, Collection, App Install, Deep Link or Lead ad only fits a squad made for its type, and Snap's goal and ad type table is checked before anything is sent. `circles` targets people around places (latitude, longitude, radius).
- **Single Snap with a link** (WEB_VIEW): `snap_create_creative`, then `snap_create_ad`.
- **Single Snap, no link** (image or video): `snap_create_creative` with `creative_type: "SNAP_AD"`.
- **Story Ad**: create the Snaps first (any of the two above), then `snap_create_story_creative` with their ids in order. Add `preview` (a 3:5 PNG tile, at least 360x600 px, and a headline of up to 55 characters) to also show it in the Stories tab.
- **Lead generation ad**: `snap_create_lead_form` (questions, privacy link, consent boxes), `snap_create_lead_creative` (an image or video that opens the form), `snap_create_adsquad` with goal `LEAD_FORM_SUBMISSIONS`, then `snap_create_ad`.
- **App Install and Deep Link ads**: upload the picture or video and a square PNG app icon, then `snap_create_app_creative` (`creative_type` APP_INSTALL or DEEP_LINK, with the App Store id and/or Google Play id), `snap_create_adsquad` with goal `APP_INSTALLS` (or another goal and `ad_type` DEEP_LINK), then `snap_create_ad`.
- **Catalog ad (Dynamic Product Ads)**: `snap_create_campaign` with `catalog_id` (SALES objective), then `snap_create_product_set` (and `snap_create_dynamic_template` if you have none), then `snap_create_adsquad` with `product_set_id` and `dpa_mode` (retargeting: viewed or added to cart but did not buy; prospecting: has not interacted), then `snap_create_creative` with `creative_type: "DYNAMIC_PRODUCT"`, then `snap_create_ad`. The ad squad and the creative must use the same product set, which the tools check. The catalog and its product feed are set up in Ads Manager or Business Manager.
- **Collection Ad**: upload a main image or video and one **square** image per product (1:1, at least 120x120 px; checked in the preview), then `snap_create_collection_creative` with 4-20 products, each with its own https page.
- **Catalog Collection Ad (dynamic)**: Snap fills the main Snap and 2 to 4 product tiles from a product set of your catalog. Make a dynamic template (`snap_create_dynamic_template`), then `snap_create_dynamic_collection_creative` with that template and a product set (it creates the tiles, the product row and the creative). Make the ad squad with `snap_create_adsquad` using `ad_type` COLLECTION, the same `product_set_id`, a pixel goal and `dpa_mode`, then `snap_create_ad`. Everything is created PAUSED. Tiles and the product row cannot be edited after they are created.

In every case `snap_create_ad` picks the matching ad type (REMOTE_WEBPAGE, SNAP_AD, STORY, COLLECTION, APP_INSTALL, DEEP_LINK or LEAD_GENERATION) and the ad starts PAUSED. Creatives never deliver on their own. Find media already in the account with `snap_list_media`, or upload with `snap_upload_media` and wait until `snap_get_media` says READY.

## Playbooks
Ready-made instructions in Claude's prompt menu (the "+" or "/" menu). They only read and preview; nothing is applied without your yes.
- **Budget review**: checks tracking first, then suggests at most 3 budget moves with previews.
- **Tracking check**: pixel, yesterday's purchases, Conversions API test events, Snap vs store revenue.
- **Competitor scan**: a competitor's ads from Snap's public Ads Gallery (Europe), and 3 ideas.
- **Fix rejected ads**: why Snap rejected each ad, and a proposed fix as a preview.
- **Weekly review**: last 7 days vs the 7 before, problems, tired ads, pacing, and up to 5 actions.
- **Launch checklist**: before turning on a paused campaign or ad squad: audience size, pixel, budget, creatives, review status, preview links. PASS / WARN / FAIL per item.
- **Replace tired ads**: finds wearing-out ads in a campaign and drafts paused replacements from new media.

## Interactive cards (MCP Apps)
In AI apps that support [MCP Apps](https://modelcontextprotocol.io), some tools show a small interactive card inside the chat instead of only text. **Where they appear:** Claude Desktop shows them with the [hosted version](hosted.md); with the local Claude Desktop extension it shows the plain data instead, and other apps may do either, because card support is up to each app and is still new. Nothing depends on them: every answer also arrives as text and data.
- **`snap_dashboard`**: spend, ROAS, purchases, cost per purchase and swipe rate for 7, 14 or 30 days (switch with the buttons), spend by day, and this month's pacing.
- **`snap_dashboard`** also lists alerts from the same days (a spend spike or drop, missing purchases, ROAS or cost per purchase moving sharply), each one dismissible.
- **`snap_campaign_board`**: campaigns or ad squads (switch with the buttons) with spend, ROAS and purchases for 7, 14 or 30 days, sorting and a "needs a look" filter. **Pause**, **Resume** and, on ad squads, **−20% / +20%** budget buttons first show the change and its spending effect (the daily budget that would start delivering, and the 24-hour total), and nothing happens until you press **Confirm**.
- **`snap_budget_advice`**: the suggested budget moves as a list to tick; the net change updates as you tick, and **Apply** previews and applies each selected move with its own approval token, one by one, stopping at the first refusal.
- **`snap_change_history`**: a filterable timeline of changes with before and after values and an **Undo** button that previews the undo first.
- **`snap_setup_check`**: what is connected and what is missing, the money limits, and whether you are asked before every change.
- **Preview card**: every tool that previews a change shows its preview as a card that leads with the spending effect in one line, then what changes, a countdown until the approval expires, **Apply** and **Cancel**, and after a single-item edit an **Undo** button (which previews the undo first).

How they stay safe: the buttons call the same tools with the same previews, approval tokens, spend limits and read-only setting as before; with `SNAP_READ_ONLY` on, Confirm and Apply stay disabled. The cards have no network access, show names from your account as plain text (never as code), and follow the app's light or dark theme (each card also has a **Light mode / Dark mode** button). In apps without card support nothing changes: the same answers arrive as text and data.

## Examples, permissions and limits
**Things to ask your assistant** (each names the tool it will use):
- "Which campaigns are running?" (`snap_list_campaigns`, status ACTIVE)
- "How is spend pacing this month?" (`snap_spend_pacing`)
- "Which ad squads are wasting money?" (`snap_budget_advice`, `snap_health_check`)
- "Create a paused traffic campaign called Spring sale." (`snap_create_campaign`, previewed first)
- "Raise the daily budget of ad squad X to 40." (`snap_set_daily_budget`, previewed, with a warning if the amount is unusual)
- "Undo the last change." (`snap_undo`)

**Snapchat permissions.** The Snapchat login must have access to the ad account in Ads Manager. Reading and changing both go through the login's own rights: if the login can edit campaigns in Ads Manager, so can this server; if it can only view, changes fail. Check the roles in Ads Manager under Members. Asking Snap for an item your login cannot see returns a 403 with a hint.

**Rate limits.** Snap limits how many requests a login may send. The server retries reads on 429 and 5xx and honours Snap's `Retry-After`; writes are retried only on 429, never after a network failure (so a change is never applied twice). If Snap still refuses, the error says how long to wait.

**Long lists.** `snap_list_*` tools take `limit`, `offset` and `response_format` (`concise` = id, name, status; `detailed` = everything). Each answer says `has_more` and `next_offset`. Results also come back as structured data next to the text.

**Evaluation questions.** `test/eval/questions.json` holds ten read-only questions with known answers; `npm test` runs them against a fake Snap.

## Influencer ad-code flow
Creators share a code like `adcode_<uuid>`. `snap_influencer_ad` claims it into the ad account (`POST /adaccounts/{id}/claim_media_by_ad_code?ad_code=&profile_id=`, parameters go in the query string), waits for the media to be READY, creates a WEB_VIEW creative on the brand profile (`SNAP_BRAND_PROFILE_ID`) and creates a **paused** ad in the ad squad you choose.
Notes from live use:
- Claiming is one-way and codes are single-use. Expired codes return "Ad code has expired" and are not consumed.
- Codes beyond their lifetime cannot be refreshed; ask the creator for a new one.
- Codes starting with `#` are for other platforms and are rejected.
