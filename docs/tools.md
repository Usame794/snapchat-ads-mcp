# Tools, ad formats and playbooks

[Back to the README](../README.md)

## Tools
| Tool | Type |
|---|---|
| `snap_ping` | check credentials |
| `snap_audience_size` | read: Snap's reach estimate for an ad squad or for targeting you are planning, with a verdict (very small / small / OK / very broad) |
| `snap_spend_pacing` | read: today's spend per active ad squad vs its budget for this time of day, month-to-date spend, projected month and, with a monthly budget, over / under |
| `snap_ad_preview` | read: a no-login preview link (90 days) and a Snapcode to scan on a phone (7 days) |
| `snap_list_dynamic_templates` | read: the ad account's dynamic templates (product layouts for catalog ads) |
| `snap_create_product_set`, `snap_create_dynamic_template` | write (preview + approval): a filtered group of catalog products; a product layout |
| `snap_check_landing_pages` | read: opens each active ad's link once (https only, never private addresses) and flags broken, slow, server-error and non-https links, links that end on another site, and links missing parameters you name |
| `snap_anomaly_check` | read: yesterday vs the usual day: spend spike or drop, zero or falling purchases (possible broken pixel), ROAS drop, cost-per-purchase spike |
| `snap_blended_roas` | read: Snap's reported revenue vs the revenue your store confirms (you give the store figure): overstates, understates or consistent |
| `snap_audience_insights` | read: who is in an audience (age, gender, languages, interests, devices) compared with everyone in the same countries, with an index |
| `snap_competitor_ads` | read: a company's ads from Snap's public Ads Gallery (no login, nothing about your account sent; Europe only) |
| `snap_capi_status`, `snap_capi_test_event` | Conversions API TEST events only: read the last test events and their errors; send one test event (previewed, email hashed). No tool sends real conversion events. |
| `snap_set_frequency_cap` | write (preview + approval): at most N impressions per person per N hours/days, or clear it |
| `snap_set_ad_schedule` | write (preview + approval): which hours of which days ads run; Snap allows it only on lifetime-budget ad squads |
| `snap_creative_compare` | read: the ads of a campaign or ad squad ranked against the median ROAS (WINNER / LAGGING), grouped by call to action |
| `snap_budget_advice` | read: suggested daily-budget moves (lower the weak, raise the proven, funded by what is freed, inside your limits), each naming the tool that applies it |
| `snap_billing_check` | read: ad account status, funding sources (card expiry, daily limit vs budgets, credit left) and a verdict |
| `snap_account_admin` | read: the ad account's settings (status, currency, time zone, billing type, spend cap), the organization's billing centers, and how many people have access with which role (emails masked); never changes anything |
| `snap_list_profiles` | read: the public profiles (brand identities) this login can use for creatives, with their ids; with only one, new creatives use it automatically |
| `snap_account_details` | read: pick one list with `what`: invoices, transactions, lead forms, mobile apps, event details, interaction zones, offer disclaimers, phone numbers (masked), organizations, organization pixels, media stats, catalog products; contact details masked, and if Snapchat does not answer it says which paths were tried |
| `snap_upload_media_from_url` | write: upload a JPEG, PNG, MP4 or MOV (up to 32 MB) from a public https link, for the hosted version; previews first, and only public https addresses are fetched |
| `snap_unused_media` | read: uploaded images and videos no creative uses (never deletes) |
| `snap_audience_health` | read: audiences that are not targetable, tiny, stale, or unused by active ad squads |
| `snap_funnel` | read: impressions → swipes → views → add to cart → checkout → purchases with the rate at each step and the weakest step |
| `snap_catalog_feed_status` | read: for each catalog feed, the last completed upload, the latest upload's status and issues |
| `snap_set_bid_strategy` | write (preview + approval): switch an ad squad between max bid and target cost with a new bid, inside the bid limits. Switching TO auto-bid is not offered (it removes the bid cap). |
| `snap_set_placement` | write (preview + approval): automatic, or custom positions (Discover feed, Camera, Spotlight, Stories...). Undo works when a placement was set before. |
| `snap_portfolio_summary` | read: all your ad accounts side by side (yesterday and last 7 days, what needs attention, totals per currency). Reads the settings files you list in `SNAP_PORTFOLIO_FILES`; the AI app cannot choose files. |
| `snap_connect` | connect an ad account from inside the chat (link, pasted address, account choice); saves access on this computer, changes no ads |
| `snap_list_campaigns`, `snap_list_adsquads`, `snap_list_ads`, `snap_list_creatives`, `snap_get_entity`, `snap_get_media`, `snap_get_stats` | read |
| `snap_dashboard`, `snap_campaign_board` | read: interactive cards (see "Interactive cards" below): an account dashboard (spend, ROAS, purchases, pacing, alerts, 7/14/30 days) and a campaign or ad squad board with Pause, Resume and budget buttons. Without card support the same numbers come back as data |
| `snap_report` | read: performance reports. `view` = `table` (ROAS, CPA, swipe rate, frequency by ad squad or ad; the default), `daily` (day by day, up to 31 days), `hourly` (by local hour of the day, last 1-7 days, best and worst hours), `compare` (two time windows side by side) or `audience` (by country, gender, age, region, dma or make) |
| `snap_health_check` | read: audits every active squad for missing buyer exclusion, high frequency, low swipe rate, low ROAS, spend with no purchases, paused parents |
| `snap_review_issues` | read: rejected / pending ads with Snap's reasons |
| `snap_start_here` | read: the first-run guide: who is connected (masked), whether changes are allowed, the limits, the active ad account (or the list to choose from), a snapshot of campaigns and ad squads, a warning about active ad squads under paused campaigns, and what to say next |
| `snap_find` | read: find campaigns, ad squads or ads by (part of) their name and get their ids, with parent names and ad squad budgets; accents and Arabic letter variants are ignored |
| `snap_delivery_check` | read: why an active ad squad is not spending: paused campaign, schedule not started or ended, no ads or none approved, no budget, missing pixel, inactive account; passes Snap's own delivery status through |
| `snap_pixel_health` | read: pixel signal readiness and event-quality issues, top priority first |
| `snap_creative_fatigue` | read: which ads are tired (ROAS down 30%+ with higher frequency or lower swipe rate), which to replace first |
| `snap_report_async_start`, `snap_report_async_status`, `snap_report_async_download` | read: very large CSV reports saved to `exports/` |
| `snap_api_get` | read-only GET for anything else (allow-listed paths, never writes) |
| `snap_list_segments`, `snap_list_pixels`, `snap_list_catalogs`, `snap_list_product_sets`, `snap_targeting_options` | read: audiences, pixels, catalogs, product sets, interest/region/language ids |
| `snap_change_log` | read the local log |
| `snap_change_history` | read: the changes made through this server, newest first, with before and after values and an Undo button for each one that can be reverted (interactive card) |
| `snap_setup_check` | read: a checklist of the login, ad account, pixel, brand profile, main country, change log and human approval, plus the money limits in use (interactive card) |
| `snap_set_status` | pause / enable one item (`id`) or up to 20 (`ids`; skips items already in that state, warns when a parent is paused) |
| `snap_set_daily_budget`, `snap_set_bid`, `snap_rename` | edit. `snap_set_daily_budget` also takes `adsquad_ids` with `mode` set or scale for up to 20 ad squads; `snap_rename` takes `ids` with `find` and `replace` for up to 20 items |
| `snap_set_targeting` | change countries, age, gender, interests, device OS, include segments, stop excluding segments; everything else is kept |
| `snap_set_schedule` | set start/end time on a campaign or ad squad (`id`), or on up to 20 (`ids`) |
| `snap_exclude_segments` | add buyer-exclusion audiences to an ad squad (`adsquad_id`), or to up to 20 (`adsquad_ids`) |
| `snap_copy_campaign` | copy a campaign (all or selected ad squads, with or without ads), paused |
| `snap_create_campaign` | create a new empty campaign, paused |
| `snap_create_adsquad` | create a new purchase-optimized web ad squad (max bid or auto-bid, interests, device OS, buyer exclusions), paused |
| `snap_create_lookalike` | create a lookalike audience from a customer-list seed |
| `snap_copy_adsquad` | copy one ad squad into a campaign, paused |
| `snap_clone_ad` | clone an ad into other ad squads, paused (skips duplicates and different product sets) |
| `snap_undo` | revert a change from the log (refuses if the field changed again since) |
| `snap_clone_creative` | duplicate a creative with a new name/headline/link |
| `snap_create_pixel_audience` | audience of people who fired pixel events (e.g. ADD_CART) |
| `snap_upload_customer_list` | customer-list audience from a local CSV; hashed locally, only hashes uploaded |
| `snap_influencer_batch` | influencer flow for up to 10 ad codes into one squad; expired codes are skipped |
| `snap_delete` | guarded delete: paused, no spend in 30 days, no active children, exact name typed |
| `snap_claim_ad_code` | claim a creator ad code (one-way, single-use) |
| `snap_upload_media` | upload a local video/image (up to 1 GB, chunked above 32 MB) to the ad account, not attached to any ad |
| `snap_create_creative`, `snap_create_ad` | creative from an image or video: WEB_VIEW (swipe-up link) or SNAP_AD (the Snap only); ad from a creative, its type taken from the creative (paused) |
| `snap_list_media` | images and videos in the account (READY by default), newest first, filter by type and name |
| `snap_create_story_creative` | Story Ad: 1-20 existing Snaps in a fixed order, with an optional tile for the Stories tab |
| `snap_create_lead_form` | Lead generation form: standard fields, custom questions, privacy link, legal text and consent boxes, optional banner and end page |
| `snap_create_lead_creative` | Lead ad creative: an image or video that opens a lead form |
| `snap_create_app_creative` | App Install or Deep Link creative: swipe-up to the app store, or into a screen of the installed app |
| `snap_create_collection_creative` | Collection Ad: a main image or video with 4-20 product tiles, each opening its own page |
| `snap_influencer_ad` | the whole influencer flow in one step: claim, wait for media, creative, paused ad |

## Ad formats
- **Goals**: `snap_create_adsquad` takes `goal`: purchase, add to cart, page view or sign-up (need a pixel), traffic (SWIPES), awareness (IMPRESSIONS), video views, landing page views, story opens, app installs (`APP_INSTALLS`) and lead form submissions (`LEAD_FORM_SUBMISSIONS`). It also takes `ad_type` (REMOTE_WEBPAGE, SNAP_AD, STORY, COLLECTION, APP_INSTALL, DEEP_LINK or LEAD_GENERATION): a Story, Collection, App Install, Deep Link or Lead ad only fits a squad made for its type, and Snap's goal and ad type table is checked before anything is sent. `circles` targets people around places (latitude, longitude, radius).
- **Single Snap with a link** (WEB_VIEW): `snap_create_creative`, then `snap_create_ad`.
- **Single Snap, no link** (image or video): `snap_create_creative` with `creative_type: "SNAP_AD"`.
- **Story Ad**: create the Snaps first (any of the two above), then `snap_create_story_creative` with their ids in order. Add `preview` (a 3:5 PNG tile, at least 360x600 px, and a headline of up to 55 characters) to also show it in the Stories tab.
- **Lead generation ad**: `snap_create_lead_form` (questions, privacy link, consent boxes), `snap_create_lead_creative` (an image or video that opens the form), `snap_create_adsquad` with goal `LEAD_FORM_SUBMISSIONS`, then `snap_create_ad`.
- **App Install and Deep Link ads**: upload the picture or video and a square PNG app icon, then `snap_create_app_creative` (`creative_type` APP_INSTALL or DEEP_LINK, with the App Store id and/or Google Play id), `snap_create_adsquad` with goal `APP_INSTALLS` (or another goal and `ad_type` DEEP_LINK), then `snap_create_ad`.
- **Catalog ad (Dynamic Product Ads)**: `snap_create_campaign` with `catalog_id` (SALES objective), then `snap_create_product_set` (and `snap_create_dynamic_template` if you have none), then `snap_create_adsquad` with `product_set_id` and `dpa_mode` (retargeting: viewed or added to cart but did not buy; prospecting: has not interacted), then `snap_create_creative` with `creative_type: "DYNAMIC_PRODUCT"`, then `snap_create_ad`. The ad squad and the creative must use the same product set, which the tools check. The catalog and its product feed are set up in Ads Manager or Business Manager.
- **Collection Ad**: upload a main image or video and one **square** image per product (1:1, at least 120x120 px; checked in the preview), then `snap_create_collection_creative` with 4-20 products, each with its own https page.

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
