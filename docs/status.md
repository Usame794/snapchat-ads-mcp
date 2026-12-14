# Status: what was verified, what is not built

[Back to the README](../README.md)

## Verified live (against the real Snapchat API)
Verified on the maintainer's own ad account. Anything not listed here is covered by mocked tests only: try it with `SNAP_READ_ONLY=1` on your account first.

**After the safety layer (November 2026):**
- Connection and settings: token refresh, `snap_ping` (shows the limits in force), start-up validation of `.env`.
- Reads: campaign and ad squad lists across more than one page, finding one campaign among about 2,000 with `name_contains`, ad squad details.
- Reports: the weekly report's account spend for a full week matched the figure in Ads Manager for the same dates and time zone. Purchases and ROAS use Snap's attribution and can differ from other tools.
- Previews: enabling a campaign and an ad squad shows what would really start delivering, including an ad squad under a paused campaign, and its daily budget matched Ads Manager.
- One real write on a throwaway campaign: preview, approval token, rename, read-back verification, audit entries (intent and result), `snap_undo` preview and undo.
- Story Ads (0.3.0): a Story creative from two existing creatives (account and type checks, fixed order), then `snap_create_ad` choosing ad type STORY, created PAUSED in a paused test ad squad.
- SNAP_AD creative (0.3.0): a Snap with no link from an uploaded vertical video.
- Collection Ads (0.3.1): 4 product tiles, the product row, the COLLECTION creative, then `snap_create_ad` choosing ad type COLLECTION, created PAUSED in a paused test ad squad. Snap refused non-square product images, which the preview now checks (0.3.2).

**Bid strategies and radius targeting (December 2026, version 0.11.15, on the hosted connector, with one test campaign; everything stayed PAUSED, nothing was enabled or deleted):**
- Create a TRAFFIC campaign and three ad squads under it (goal SWIPES, one country, the minimum daily budget): a max bid, a target cost and auto-bid. Snap stored each as asked (`LOWEST_COST_WITH_MAX_BID`, `TARGET_COST` with the bid, `AUTO_BID` with no bid).
- `snap_set_bid_strategy`: max bid to auto-bid and back, each change read back and verified; then `snap_undo` of the last change, also verified.
- Point-radius targeting: an ad squad with one 5 km circle around a city centre; Snap stored the circle exactly (latitude, longitude, radius and unit, operation INCLUDE).
- Every created item showed as PAUSED afterwards.

**Catalog Collection ads (December 2026, version 0.11.18, on the hosted connector, on a real catalog account; everything stayed PAUSED, nothing was enabled or deleted):**
- `snap_create_dynamic_collection_creative`: Snap accepted the creative elements, the interaction zone and the COLLECTION creative with render type DYNAMIC, using an existing dynamic template and product set. Snap listed it as a real dynamic Collection (headline kept, template and product set linked), pending review.
- Then a catalog ad squad (ad type COLLECTION, product set, purchase goal, auto-bid, minimum budget) and `snap_create_ad` with ad type COLLECTION: created PAUSED.
- The preview card's Apply button created each item before the chat's confirm call; that call was refused with "approval_token was already used" and nothing was duplicated (one ad in the squad).
- Limits seen on a very large account (over 10,000 creatives and ads): name search (`snap_find`, `snap_list_creatives`) cannot reach the newest items, so an item must be checked by its id.

**Auto-apply of changes that add no spending (December 2026, version 0.11.21, on the hosted connector, with one test campaign; it stayed PAUSED, nothing was enabled or deleted):**
- `snap_create_campaign` with no preview step first: the single call created the campaign, reported it as applied without a click, wrote the audit entry, and Snap listed it as PAUSED. Enabling, budget raises, delete and undo still stop at a preview (covered by mocked tests only).

**Before the safety layer (earlier tests, on throwaway paused objects):** pause/enable (single and bulk), budget, bid, targeting, schedule, bulk edits, campaign / ad squad copy, ad and creative clone, create campaign and ad squad, lookalike and pixel audiences, customer-list audience (with fake data), influencer flow and batch, media upload (simple and chunked), async reports, health check, review issues, pixel health, and the guarded delete (on a throwaway campaign).

**Read-only run of `verify` on the maintainer's real ad account (November 2026, 23 of 24 tools worked; and 20 of 24 with none failed on a second account connected through the shared login, the rest skipped for optional settings):** `snap_ping`; the campaign, ad squad, media and audience lists; spend pacing; anomaly check; funnel; hourly report; billing check; audience health; unused media; budget advice; landing page check; health check; review issues; dynamic template list; catalog feed status; pixel health; audience size; audience insights; and the public Ads Gallery lookup. That run found real bugs that mocked tests could not (Snap's account-level stats accept only the `spend` field; the landing page check read too much; a shop's bot protection answered 403), all fixed in 0.9.1 and after.

**Not verified live:**
- Everything else that **writes** and was added in 0.7.0 or later, including lead form and lead ad creation and App Install and Deep Link creatives: catalog ad creation (product sets and templates are not yet run live; the catalog campaign, ad squad, Collection creative and ad were, see above), frequency cap, ad schedule, placement, and the new ad squad goals other than SWIPES (bid-strategy switching, the three bid strategies and radius targeting were verified live in December 2026, see above). Built from Snap's documentation and mocked tests. **Lead forms (December 2026):** the first live try failed with Snap error E25022 because the form had no `default_end_page` (headline and description), the field Snap uses on forms made in Ads Manager. It is now always sent; the fix was run live on 12 December 2026 (version 0.11.26): the form was created and Snap returned it with the end page. **Run live on 14 December 2026 (version 0.11.27), all PAUSED on the test account:** a lead creative from that form, a lead ad squad (goal LEAD_FORM_SUBMISSIONS, needs a max bid; auto-bid is refused with a clear message before anything is sent) and a lead ad; an App Install creative and a Deep Link creative (icon uploaded with `snap_upload_media_from_url`), an App Install ad squad and ad; a Story creative from two new Snap creatives, a Story ad squad and ad; a customer-list audience from pasted emails, then `snap_update_audience_users` add and remove and `snap_update_audience` (name and retention, checked by reading the audience back). Found: the Story tile image must be 3:5 portrait (Snap error E2601); the parameter text now says so. Dynamic templates were run live and work. Product sets could not be tested (no catalog on the test account).
- The Conversions API test tools (they need a Conversions API token: `SNAP_CAPI_TOKEN`), the portfolio summary (needs a second settings file), blended ROAS (needs your store's revenue), creative comparison, ad preview, and the playbooks.
- The shared login for people **outside** the maintainer's organization, and the Claude Desktop extension's login. (Setup's shared login, the account list and renewing the login through the service were run live on the maintainer's account.)
- The 24-hour spend limit and absolute limits on real writes (mocked tests only), `SNAP_HUMAN_APPROVAL=elicit` in Claude Code, `snap_create_creative` with a WEB_VIEW link, a campaign-level `snap_set_daily_budget`, a successful `snap_delete` of an ad squad, ad or audience, a customer-list upload of real data, and Node 18 / 20 outside CI.

## Not built
- An independent security review of the hosted version, and Snap's confirmation that one shared app may serve other advertisers (see "Hosted version"). The optional shared login service (`broker/`) only passes Snapchat logins along; the local tool always runs on your own computer.
- Lens creatives; reach-and-frequency budgets; position-level reports; custom placement on ad squads that use content inclusion or exclusion lists. (Lead forms, lead creatives and ads, App Install and Deep Link creatives and ads, point-radius targeting and auto-bid squads have now been run live; the APP_INSTALLS goal itself has not.)
- Anything that spends money without a separate, explicit enable step.
