# Texts for MCP directory listings

Ready to paste when submitting the server to a directory. Facts match the README: 92 tools, free and open source (MIT), hosted connector or local install, every change previewed first and everything created paused, unofficial (not affiliated with Snap Inc.).

Common details (use the ones each form asks for):

- **Name:** Ads MCP for Snapchat
- **Repository:** https://github.com/Usame794/snapchat-ads-mcp
- **npm package:** `ads-mcp-for-snapchat` (run locally with `npx -y ads-mcp-for-snapchat`)
- **Hosted connector (remote MCP URL):** https://ads-mcp-remote.ads-mcp.workers.dev/mcp
- **MCP Registry name:** `io.github.Usame794/ads-mcp-for-snapchat`
- **License:** MIT
- **Categories / tags:** advertising, marketing, snapchat, ads, analytics, reporting, campaign-management, social-media
- **Transport:** hosted: streamable HTTP with sign-in through Snapchat (OAuth); local: stdio
- **Contact for privacy questions:** osamagamal794@gmail.com (listed in `PRIVACY.md`)
- **Disclaimer (always include):** Unofficial. Not affiliated with or endorsed by Snap Inc.

## Where to submit, in this order

Checked in November 2026 from public guides and Anthropic's docs. Sites change; read each site's own page before you submit.

1. **Official MCP Registry: done.** `io.github.Usame794/ads-mcp-for-snapchat`, updated on every release. Other directories (Glama, PulseMCP) say they read from it.
2. **Glama** (glama.ai): it indexes open-source servers from GitHub by itself. Sign in with GitHub, find the listing, and claim it to edit the description.
3. **Smithery** (smithery.ai): add it from the web dashboard or its command line. Its model has changed recently, so read its current publish page.
4. **mcp.so:** use the Submit button on the site or its GitHub issues page.

**Status (December 2026):** the owner reports that Glama, Smithery and mcp.so have been submitted and are still waiting for their review. The pages were not checked from this repository; once a listing is approved, confirm it shows the current version and description.
5. **PulseMCP** (pulsemcp.com): its submit page has said it is not taking new servers for now. It picks servers up from the official registry, so there may be nothing to do.
6. **awesome-mcp-servers** (the punkpeye list on GitHub): open a pull request that adds one line. It lists servers you install yourself, so submit the local install (the npm package), not the hosted URL.
7. **Anthropic's connectors directory** (hosted connector only): submit at claude.ai/directory/manage on a paid Claude plan (an Owner on Team and Enterprise). Publishing to the MCP Registry does not make it appear in Claude. Before submitting: every tool needs a title and a read-only or destructive hint (done since this release), test every tool with the MCP Inspector and as a custom connector in Claude, and expect an automatic policy scan. It is listed as a community connector by default. Read Anthropic's review criteria first, and settle Snap's permission for the shared app before submitting the hosted URL.

Submit the local install to steps 2 to 6 first. They carry none of the hosted risks.

## One line (about 100 characters)

Run your Snapchat ads from your AI assistant: reports, audits and previewed, paused-by-default changes.

## Short description (about 300 characters)

A free, open-source MCP server for the Snapchat Marketing API. Ask in plain words how your ads are doing, why a campaign is not spending, or to launch a campaign. 92 tools. Every change is previewed first and everything new is created paused. Use the hosted connector (nothing to install) or run it locally.

## Long description

**Let your AI assistant run your Snapchat ads.** Ads MCP for Snapchat is a free, open-source (MIT) MCP server for the Snapchat Marketing API. Ask in plain words and get a short answer; approve changes before anything happens.

**What you can ask**
- "How is my account doing this week?" A dashboard of spend, ROAS and purchases, with pacing for the month.
- "Which ad squads are not spending, and why?" Paused parents, payment problems, rejected ads, audience and schedule issues.
- "Is my billing healthy?" Funding source, credit left and overdue invoices.
- "Pause everything that wastes money." You see the list first; nothing changes until you say yes.
- "Launch a lead campaign with this form." Campaign, ad squad, creative and ad, all created paused.
- "Create an audience from this customer list." Emails and phone numbers are hashed before they leave your computer.
- "Undo the last change."

**Why it is safe to use**
- Every change is previewed first, and nothing is sent before you confirm.
- Everything new is created paused; enabling is a separate step.
- Undo and an audit log with before and after values for every change.
- Each account's own time zone, so "yesterday" means yesterday where the account is.
- Over 580 automated tests, none of which touch a real account.

**Two ways to use it**
- **Hosted:** nothing to install. Add the connector URL in Claude (or another MCP app that supports remote servers) and sign in with Snapchat.
- **On your computer:** `npx -y ads-mcp-for-snapchat` or a Claude Desktop file; your login token stays on your computer.

**Who it is for:** brands and in-house marketers, agencies and freelancers with several ad accounts, app and lead-generation marketers, and developers who want a tested, readable MCP server for the Snapchat Marketing API.

*Unofficial. Not affiliated with or endorsed by Snap Inc. This tool can change real ad campaigns that spend real money; review every preview before approving.*

*The hosted connector caps budgets and bids by default (you also approve every change) and has not had an independent security review. If you prefer, run it on your own computer, where your login token never leaves it.*

## Example prompts for the listing

1. "Use snap_start_here and show me my ad accounts."
2. "How did my ads do the last 7 days compared with the 7 before?"
3. "Which of my ads look tired and should be refreshed?"
4. "Why is my ad squad not delivering?"
5. "Create a paused traffic campaign for my new landing page and show me the preview."

## Per directory notes

- **Smithery, PulseMCP, mcp.so, Glama:** submit the repository URL; they read the README. Use the one line and short description if a form asks.
- **Anthropic connectors directory:** a remote-server listing will likely ask for the hosted URL above, the privacy policy (`PRIVACY.md`), the security policy (`SECURITY.md`) and the long description. Say clearly that the hosted connector has no spending caps of its own and that each person approves every change.
- **MCP Registry:** already published as `io.github.Usame794/ads-mcp-for-snapchat`; it updates on every release.
