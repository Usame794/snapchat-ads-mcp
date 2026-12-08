# Security review of the hosted connector (December 2026, version 0.11.19)

Scope: everything in `remote/` (sign-in, the per-person database, the approval page, rate limits, encryption), read line by line, plus `npm audit` for the root and `remote/` packages (0 known vulnerabilities). This is a self-review by the maintainer's assistant, **not an independent audit**. The hosted pages still say "not independently reviewed", and that stays true.

## What holds up
- **People are separated.** Each person has their own Durable Object and database. The public route rebuilds every request, so a caller cannot choose the internal path or the user id; the `x-user-id` header is set only from the verified sign-in.
- **Write access cannot be raised by the app.** The "allow changes" and approval-mode choices are made on the service's own consent page and stored in the token's scope; the connecting app cannot change them. `HOSTED_READ_ONLY=1` turns changes off for everyone at once.
- **The Snapchat token is encrypted** (AES-GCM, key derived per person, the person's id bound in, so a copied record does not open elsewhere). Rotating refresh tokens are re-saved.
- **The approval page** needs a signed cookie from the browser that signed in (HttpOnly, Secure, SameSite=Lax, path-limited), an unguessable link (24 random bytes), one decision per change, a 10-minute life, and the change is bound to the exact approval token. The AI app never sees the cookie, so text hidden in an ad name cannot approve anything for the person. Cookie signatures are checked in constant time.
- **Pages** escape everything that came from outside, send a strict content-security-policy (including `frame-ancestors 'none'`), `no-store` and `nosniff`.
- **Sign-in** is handled by Cloudflare's OAuth library (state, PKCE, consent bound to the browser). The consent page shows who the app is and where access goes. Registration, sign-in and approval are rate limited per address; tool calls per person.
- **Member control**: allow list, block list and an emergency read-only switch.
- **Logs** only keep short error messages, never tokens.

## Fixed in this release
1. **Large changes could not be approved on the approval page.** The stored summary was cut at 6,000 characters in the middle of its JSON, so reading it back failed and the page showed "Something went wrong". It failed safe (nothing was approved) but made approval mode unusable for big bulk changes. A long preview is now shortened as a value, with a visible "shortened" note, and an unreadable old record no longer breaks the page.
2. **The approval link could travel in a Referer header** if the person clicked the GitHub link in the page footer. Pages now send `Referrer-Policy: no-referrer`. (The link was single-use and also needed the cookie, so the risk was low.)
3. **`DEV_FAKE_SNAP_URL` is now ignored unless the Worker's own address is local.** It exists for the local test setup; if it were ever left on a deployed Worker it would have sent the Snapchat client secret and sign-in codes to another server.
4. The approval page now says when the details were shortened (it cut them at 4,000 characters without saying so).

## Update after the review: the approval page is off by default
People using the connector every day found the approval links tiring (one link per ad, copy or campaign when someone had chosen "every change"), so the owner decided to remove them. The page is now off for everyone unless the operator sets `HOSTED_PAGE_APPROVAL=1`; the sign-in page no longer offers it and older "page" choices are ignored. The protection against text hidden in an ad name or web page that tries to make the AI spend money is therefore now: the preview, the one-use approval code, everything created paused, the card's Apply button, and **the AI app's own permission prompt**. Keep that prompt on for tools that change things (do not tick "always allow" for this connector's write tools unless you accept the risk). A daily cap (`HOSTED_LIMITS=on`) remains available to the operator. Changes that add no spending are also applied by the AI's first call (auto-apply), so text hidden in an ad name could make the AI create paused junk; nothing can start delivering or be deleted that way, and `snap_undo` and the audit log cover it.

## Remaining risks (decisions for the owner, not bugs)
- **Approval is "never" by default.** (Update, 0.11.23: spending caps are now ON by default on the hosted connector; the paragraph below describes the earlier state.) With those defaults, the only thing standing between text injected into an ad name or a web page and a real spend is the AI app's own permission prompt, and many apps let people tick "always allow". Recommendation: make the consent page default to **"Only for changes that spend money or delete"**, and consider switching `HOSTED_LIMITS=on` (a generous daily cap). This changes the experience for new sign-ins, so it is left for you to decide.
- **The operator can decrypt stored tokens** (one `TOKEN_KEY` for everyone). This is stated on the sign-in and privacy pages. Anyone who can read the Worker's secrets and its storage can act on connected accounts. Keep the Cloudflare account on two-step sign-in and the API token limited to "Workers Scripts: Edit".
- **The signed-in cookie has no server-side expiry or revocation.** It lasts 30 days in the browser; a stolen cookie works until `TOKEN_KEY` changes. `snap_disconnect` deletes the person's data, so the cookie then opens an empty approval list. Low risk (HttpOnly, Secure, and it is useless without the unguessable link).
- **`snap_disconnect` does not revoke the OAuth grant** held by the AI app; it only deletes the stored Snapchat connection, so that grant stops working ("Not connected"). Revoking the app in Snapchat Business Manager is still advised.
- **In-memory per-person limit resets** if the Durable Object is evicted (lenient but safe). Cloudflare's own limits apply on top.
- **Approving apps register themselves** (dynamic client registration, as MCP requires). A malicious app can ask for consent under a friendly name; the page shows the app's address and whether it is a loopback address, and registrations are limited to 10 an hour per address on the free plan.

## Not covered
No penetration test, no review of Cloudflare's OAuth library or Snapchat's side, no review of the local (stdio) mode beyond what its tests cover.
