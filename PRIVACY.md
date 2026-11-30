# Privacy

Ads MCP for Snapchat is open-source software that runs **on your own computer**. This page covers the optional **shared login service**, the tool itself, and the separate **hosted version**.

## The tool (on your computer)
- Your settings, the change log and exports stay on your computer. Nothing is sent to the maintainer.
- It talks to Snapchat's servers with your login to read and change your own ad account, as you ask. It also contacts the addresses listed in `SECURITY.md`.
- Your AI app (for example Claude) sees the data the tool returns, under that app's own terms.

## The shared login service (optional)
The default service is at `https://ads-mcp-for-snapchat-login.ads-mcp.workers.dev`. It is run by the maintainer of this project on Cloudflare Workers; the code it runs is `broker/worker.js` in this repository. Set `SNAP_BROKER_URL=off` to turn it off, or point `SNAP_BROKER_URL` at your own copy.

The service lets you log in with Snapchat without creating your own Snapchat app. It is a small, stateless program (`broker/worker.js`, running on Cloudflare Workers).

**What it does**
- At login, Snapchat sends it a one-time code. It exchanges that code, using the shared app's secret, for your refresh token.
- It immediately **seals** that token to a key that only your computer holds, and sends it to your own computer (an address starting with `http://127.0.0.1`, which is your machine). After that it cannot read it again.
- Later, your computer sends its refresh token to the service to get a short-lived access token, because that step needs the app's secret.

**What it does not do**
- It stores **no** tokens, no ad account data, no names, emails or IP addresses. It has no database and writes no logs of its own (a test checks the code uses no storage and no logging).
- It cannot read your ad account: your computer talks to Snapchat directly.
- It does not sell, share or analyze anything.

**Good to know**
- While a request is being handled the service holds your refresh token in memory, as it must. Its hosting provider (Cloudflare) may keep standard request metadata under its own terms.
- If you prefer, skip the shared login and use your own Snapchat OAuth app (see the README). You can also run your own copy of the service (`broker/README.md`).
- To stop access: revoke the app in Snapchat Business Manager and delete your settings file.

## The hosted version
This is separate from the local tool. It runs on the maintainer's Cloudflare account and is open to anyone with a Snapchat login; the operator may block a person or switch changes off for everyone. If you use it:

**What is stored for you** (in a private database that only your own connection reads)
- Your Snapchat **refresh token, encrypted**, so the service can act on your ad account for you.
- A one-way code made from your Snapchat member id (your member id itself is not stored with your data), the names and ids of the ad accounts you can reach (to offer the choice), your chosen ad account and its currency, and your settings.
- Separately, the operator may keep a **list of approved or blocked Snapchat member ids** as a service setting, to decide who may sign in.
- A **change log**: what was changed through the service and when, with before and after values and item names and ids, plus short-lived approval codes. It is used for undo.

**Customer lists:** if you upload a customer list through the chat (hosted version), the emails or phone numbers you give pass through the service's memory for that moment so they can be hashed. They are not stored or logged; only SHA-256 hashes are sent to Snapchat. Your AI app sees them as part of your conversation, under its own terms.

**What is not stored:** your campaign data, reports and performance numbers are fetched from Snapchat when you ask and are not kept. The service writes no log of your requests; Cloudflare may keep standard request metadata under its own terms.

**Who can read it:** the operator of the service holds the keys that protect the stored token and **could decrypt it**. Sign in only if you trust the operator. Your AI app sees what the tools return, under that app's own terms.

**Control:** the consent page asks separately for permission to make changes ("Allow changes" is ticked by default so you can launch and edit; untick it for a read-only connection). `snap_disconnect` deletes everything stored about you. Also revoke the app in Snapchat Business Manager.

This is an unofficial project and is not affiliated with or endorsed by Snap Inc.

## Contact
For privacy questions or to ask for your data to be deleted from the hosted version, email **osamagamal794@gmail.com**. You can also run `snap_disconnect` yourself, which deletes everything stored about you. For security problems, please use the private report described in [SECURITY.md](SECURITY.md) instead of email.
