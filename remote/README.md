# Hosted version (work in progress)

A Cloudflare Worker that serves the same tools over HTTP, so apps that cannot run a program on your computer can use them.
Status: **spike**. It starts in the local Workers runtime, lists the tools and serves the card pages. It has **no sign-in,
no per-user storage and no Snapchat connection yet**, so do not deploy it.

Try it locally:

    node remote/build-assets.mjs
    npx wrangler dev --config remote/wrangler.toml --local

Plan: (1) storage layer for the logs (done, `src/storage.js`), (2) per-user Durable Object storage, (3) sign-in and a test deploy.
