# Hosted version (live, unofficial)

A Cloudflare Worker that serves the same tools over HTTP, so apps that cannot run a program on your computer (claude.ai and others)
can use them. Design: `DESIGN.md`.

**Status: deployed on the maintainer's Cloudflare account. Whether it is open to everyone is one setting (`ALLOWED_MEMBERS`).**

What it does:
- Sign-in with the OAuth library (`@cloudflare/workers-oauth-provider`), a consent page, then Snapchat's own login.
- Access: `ALLOWED_MEMBERS` is a list of Snapchat member ids, or `*` for everyone. `BLOCKED_MEMBERS` always refuses the ids listed, even when everyone is allowed. `HOSTED_READ_ONLY=1` turns changes off for everyone at once (the emergency switch). Someone not allowed sees a "not approved" page with their own code. Changes are applied only after the person presses Approve on the service's own page (`HOSTED_INCHAT_APPROVAL=1` puts the approval back in the chat; not recommended). `HOSTED_LIMITS=on` puts the default spending caps back on the hosted connector (by default there are none; each person approves every change on the approval page). Each person chooses on the sign-in page how often the approval page is needed (none by default, or for spend and delete only, or for every change).
- `/terms`, `/privacy` and `/support` pages are served and linked from every page.
- Read-only unless the person ticks the changes box. Everything created is paused; previews and approval tokens as in the local version.
- One Durable Object per user: encrypted Snapchat refresh token, settings, and the change and audit logs (limits and undo).
- `snap_disconnect` deletes the user's stored data.

Run the end-to-end check (needs workerd, so it is not part of `npm test`):

    cd remote && npm install && cd ..
    node remote/build-assets.mjs
    node remote/e2e.mjs

Limits: sign-in endpoints are rate-limited per IP address (`RL_REGISTER_PER_HOUR`, default 10; `RL_SIGNIN_PER_MIN`, default 60), tool calls per person (`RL_MCP_PER_MIN`, default 120), and logs keep 90 days / 20,000 lines. Known gaps before real use: `snap_connect` and other local-file tools are still listed but cannot
work here; the first request after a restart costs more CPU than the free plan's 10 ms (not measured on a real deploy yet);
the operator holds the keys that protect stored tokens (stated on the privacy page); not independently reviewed.

Settings a deploy needs: `PUBLIC_URL`, `SNAP_CLIENT_ID`, `SNAP_CLIENT_SECRET`, `USER_ID_KEY`, `TOKEN_KEY` (each key 32+ random characters),
`ALLOWED_MEMBERS`, and a KV namespace for `OAUTH_KV`. `DEV_FAKE_SNAP_URL` is for the local test only and must never be set when deployed.

## The free plan and the $5 plan
The hosted version runs on Cloudflare's free plan, which allows 50 outgoing requests per call, 1,000 new KV records a day and 10 ms of processing per call. To keep every call under those, one call stops at 40 requests, a person may make 120 calls a minute, and the sign-in limits are 60 a minute and 10 app registrations an hour per IP address.

After subscribing to **Workers Paid** ($5 a month for the account), remove the `#` before `[vars]` and `PAID_PLAN = "1"` in `wrangler.toml` and run `npx wrangler deploy`. That raises the per-call cap to 900 requests, a person to 300 calls a minute and the sign-in limits to 240 a minute and 60 registrations an hour, and lets the delivery check read up to 860 requests and 80 ad squads at once. `REQUEST_CAP`, `RL_MCP_PER_MIN`, `RL_SIGNIN_PER_MIN` and `RL_REGISTER_PER_HOUR` override any of these individually. Set a Workers spending limit and an email alert in the Cloudflare dashboard as well.
