# Hosted version, step 3: sign-in and Snapchat connection (design)

Status: proposal, nothing built. Read this before building; change it first if you disagree.

## Goal
Someone adds our server as a custom connector in claude.ai (or another app that supports remote MCP), signs in with Snapchat once,
and then uses the same tools, limits and approvals as the local version, without installing anything.

## Parts
1. **MCP sign-in (OAuth 2.1).** The app (claude.ai) signs the user in to *us* with Cloudflare's `@cloudflare/workers-oauth-provider`
   (registration, PKCE, token issue and refresh; it keeps grants in KV, stores tokens only as hashes, and encrypts what we attach
   to a grant). Our part: the `/authorize` page.
2. **Snapchat connection.** `/authorize` sends the user to Snapchat's login with the shared app (same client as the current login
   service; its id and secret are Worker secrets). On return we read the member's identity from Snapchat and finish the grant.
3. **User id.** `userId = HMAC(secret, Snapchat member id)`. Not guessable, stable across sign-ins, never typed by a caller.
   It picks the Durable Object (step 2 already isolates logs per user).
4. **Token storage.** The Snapchat refresh token lives in that user's Durable Object, encrypted with AES-GCM under a key derived
   (HKDF) from a Worker secret and the user id. A rotated token replaces the old one. **Honest limit:** whoever controls the Worker's
   secrets (you) can decrypt it; this is an operator-trusted design, and the privacy page must say so.
5. **Tools.** Each request runs inside the user's Durable Object with a real Snapchat client built from that user's token.
   Same `registerTools`, same limits, same ledger (step 2 storage).
6. **Disconnect.** A `snap_disconnect` tool and a web page delete the user's database, grants and tokens, and tell the user to
   revoke the app in Snapchat Business Manager.

## Safety defaults for the hosted version
- **Read-only until the user turns writes on**, per account, with a clear consent step on the sign-in page. Default limits as local.
- Everything created is still PAUSED; preview then approval token as today. The approval token store is per user.
- Per-user request caps and a rate limit on `/authorize`, `/token` and `/mcp`.
- Logs trimmed to what the limits need (25 hours) plus a bounded audit history.
- No local-file tools in the hosted build (folder uploads, clipboard, customer-list files); link-based versions later.
- Allowlist mode first: only Snapchat member ids you list can sign in, until the review below is done.

## Free plan limits that matter (checked against Cloudflare's published free limits; verify on deploy)
- Workers: about 100,000 requests a day; 10 ms CPU per request (waiting on Snapchat does not count). **Risk:** building the tool
  list costs about 25 ms in Node. Mitigation: keep one built server per Durable Object instead of per request; measure on deploy.
- KV (used by the OAuth library): about 1,000 writes a day. Each sign-in and token refresh writes a few keys. Enough for a handful
  of users, not for a public launch; the paid plan ($5 a month) lifts it.
- Durable Objects with SQLite: allowed on free with daily limits; fine for logs of a few users.

## Tests
- OAuth flow end to end in the local runtime with a fake Snapchat server (state, PKCE, wrong user, replay, expired code).
- Encryption: round trip, wrong user id fails, tampered ciphertext fails, rotated token replaces the old.
- Two users never see each other's logs, tokens or approvals (extend the step 2 checks).
- Read-only default really blocks writes until consent.
- Then an independent review of this folder before the allowlist is opened.

## Needs from you
- Run `wrangler login`, create the KV namespace, set secrets (`SNAP_CLIENT_ID`, `SNAP_CLIENT_SECRET`, `COOKIE_KEY`, `TOKEN_KEY`), deploy.
- Add the new redirect address to the Snapchat app (a second callback next to the current one).
- Decide on the open items below.

## Open items (not decided)
1. **Snapchat's rules for the shared app.** If the app is not approved for other advertisers, other people cannot sign in at all
   (open task: ask Snap). This is the biggest unknown for a public launch; it does not block the allowlist test with your own account.
2. **Operator-trusted token storage** (point 4): acceptable, or do you want users to bring their own Snapchat app instead?
3. **Domain.** A `workers.dev` address works for the test; claude.ai's directory will want a stable domain you control.
