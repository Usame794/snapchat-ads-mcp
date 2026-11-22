# Hosted version (work in progress)

A Cloudflare Worker that serves the same tools over HTTP, so apps that cannot run a program on your computer can use them.
Status: **spike, step 2 of 3**. In the local Workers runtime it lists the tools, serves the card pages, and gives every user a
private database (a Durable Object per user) for the change and audit logs. It has **no sign-in and no Snapchat connection yet**,
so the user comes from a header anyone can set. It therefore refuses to run unless `ALLOW_INSECURE_SPIKE=1`. **Do not deploy it.**

Try it locally:

    node remote/build-assets.mjs
    npx wrangler dev --config remote/wrangler.toml --local --var ALLOW_INSECURE_SPIKE:1

Plan: (1) storage layer for the logs (done, `src/storage.js`), (2) per-user Durable Object storage (done, `remote/store.js`), (3) sign-in with Snapchat and a test deploy.

Checked by hand in the local runtime (not in the automated tests, which cannot run the Workers runtime): two users write and read
separately, rows survive a restart, a request without a user is refused. Logs are never trimmed yet; that comes before real use.
