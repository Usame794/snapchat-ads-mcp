# Ads MCP for Snapchat

**Let your AI assistant run your Snapchat ads.** Ask in plain words, get a short answer, and approve changes before anything happens.

[![npm](https://img.shields.io/npm/v/ads-mcp-for-snapchat)](https://www.npmjs.com/package/ads-mcp-for-snapchat)
[![tests](https://github.com/Usame794/snapchat-ads-mcp/actions/workflows/test.yml/badge.svg)](https://github.com/Usame794/snapchat-ads-mcp/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

An open-source [MCP](https://modelcontextprotocol.io) server for the Snapchat Marketing API. Use it **hosted (nothing to install)** or **on your own computer**, with Claude, ChatGPT and other MCP apps.

> **Unofficial.** Not affiliated with or endorsed by Snap Inc. This tool can change real ad campaigns that spend real money. You use it at your own risk (see [LICENSE](LICENSE)). Review every preview before approving.

## What you can ask

- **"How is my account doing this week?"** A dashboard of spend, ROAS and purchases, with pacing for the month.
- **"Which ad squads are not spending, and why?"** It looks for the reasons it can find: paused parents, payment problems, rejected ads, audience and schedule issues.
- **"Is my billing healthy?"** Funding source, credit left, and invoices that are overdue.
- **"Pause everything that wastes money."** It shows you the list first, and nothing changes until you say yes.
- **"Launch a lead campaign with this form."** Campaign, ad squad, creative and ad, all created paused.
- **"Build a Story ad from these five photos."** Upload, cover tile, squad and ad.
- **"Create an audience from this customer list."** Emails or phone numbers are hashed before they leave; only hashes go to Snapchat.
- **"Undo the last change."**

## Why this one

- **It can launch and change campaigns, not just read them.** Campaigns, ad squads, creatives, ads, budgets, bids, schedules, targeting, audiences and catalogs. 90 tools.
- **Every change is previewed first.** You see what will change, then confirm. Nothing is sent before that.
- **Everything new is created paused.** Enabling is a separate step, and the preview shows what would really start spending.
- **Undo and an audit log.** Every change is recorded with before and after values.
- **Short, plain answers** in your language, with interactive cards in Claude (a dashboard, a board of campaigns, a preview you can confirm).
- **Each account's own time zone,** including clock changes, so "yesterday" means yesterday where the account is.
- **Open source (MIT) and tested:** over 570 automated tests that never touch a real account.

## Get started in 2 minutes

**1. Add the connector.** In your AI app add this address as a custom connector:

```
https://ads-mcp-remote.ads-mcp.workers.dev/mcp
```

- **Claude:** Settings, Connectors, **Add custom connector**. Name it `Ads MCP for Snapchat` and paste the address.
- **ChatGPT:** Settings, Apps, Advanced settings, **Developer mode**, then create a connector with that address and OAuth. [Full steps](docs/chatgpt.md) (not tested yet, so tell us how it goes).

**2. Sign in with Snapchat.** Press **Connect** and use the Snapchat login you use for Ads Manager. It starts **read-only**. Tick "allow changes" on that page when you want to launch or edit things.

**3. Say:** `Use snap_start_here`. Pick your ad account by name, then ask anything from the list above.

Prefer to keep everything on your own computer? See [running it locally](docs/local-setup.md): a Claude Desktop file (no terminal) or `npx -y ads-mcp-for-snapchat setup`.

| | Hosted | On your computer |
|---|---|---|
| Install | none | one file or one command |
| Where your login token lives | encrypted on the maintainer's Cloudflare account | only on your computer |
| Works with ChatGPT and other remote-only apps | yes in design, [not tested yet](docs/chatgpt.md) | no |
| Interactive cards in Claude | yes | not in the Claude Desktop extension |
| All 90 tools | yes | yes |
| Spending caps | none: you decide, your AI app's prompt is the approval | yes, limits you set |
| Pictures, videos, customer lists | from a public link or pasted values | from files in `~/SnapAds` |

## How safe is it?

- Every write is a **two-step**: a preview, then a confirmation with a single-use approval code bound to exactly that change.
- Things are **created paused**, and each change checks that it belongs to your ad account.
- **Locally**, hard spending limits apply (you set them). **On the hosted connector there are no spending caps:** each person decides the amounts, so keep your AI app's permission prompt **on** for tools that change things. You can also ask for an extra approval page of the service when you sign in.
- The hosted service keeps your Snapchat login token **encrypted, and the operator holds the keys and could decrypt it**. Only sign in if you trust the operator; you can delete everything with `snap_disconnect` and revoke the app in Snapchat Business Manager at any time.

Details: [safety, limits and terms](docs/safety.md) and [what the hosted version stores](docs/hosted.md).

## How this relates to Snap's own Ads MCP server

Snap runs its own hosted Ads MCP server. According to Snap's documentation it is **read-only**: an agent can read Snapchat Ads data but cannot create, update or delete anything.

- **Only need to look at your numbers?** Snap's own server is the simplest way, and you don't have to install anything.
- **Want to launch and change campaigns?** That is what this project is for, with previews, approval, undo and an audit log.
- You can use both side by side.

This project is unofficial and is not made, endorsed or supported by Snap.

## Documentation

- [Tools, ad formats and playbooks](docs/tools.md): every tool, how to build each ad type, ready-made questions.
- [Running it on your own computer](docs/local-setup.md): setup, several ad accounts, scheduled reports.
- [The hosted connector](docs/hosted.md) and [ChatGPT setup](docs/chatgpt.md).
- [Safety, limits and terms](docs/safety.md): every setting and what it does.
- [Status](docs/status.md): what was verified on a real account, and what is not built.
- [Architecture](ARCHITECTURE.md), [privacy](PRIVACY.md), [security policy](SECURITY.md), [contributing](CONTRIBUTING.md), [changelog](CHANGELOG.md).

## Honest status

- Reports, audits, billing checks, dashboards and the basic campaign flows have been used on a real account. Lead generation, App Install, Deep Link and Story and Collection ads are built from Snap's reference with mocked tests, and **have not been run on a live account yet**. If Snap refuses something, its message says why; please open an issue.
- The hosted connector has been tested with **Claude only**. ChatGPT has not been tried yet.
- Not built: Lens creatives, reach-and-frequency budgets, position-level reports, custom placement lists.
- It is run by one independent maintainer and has not had an independent security review.

## Development

`npm ci`, then `npm test` (all tests use a mocked API; none touch your account). See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes. Found a security problem? Use the private form described in [SECURITY.md](SECURITY.md), not a public issue.

MIT licensed. "Snapchat" is a trademark of Snap Inc., used only to say which API this tool works with.
