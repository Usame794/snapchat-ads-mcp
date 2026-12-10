---
name: ads-mcp-for-snapchat
description: Set up the MCP for Snapchat Ads connector for the user (hosted, or on their own computer) and then use it well. Use when the user asks to connect Snapchat Ads to their AI app, or to run, check or launch Snapchat ad campaigns through this MCP server.
---

# Set up and use MCP for Snapchat Ads

You are helping a person connect their own Snapchat ad account to their AI app. Be brief, plain and careful: this tool can change real campaigns that spend real money. Follow the steps in order, and say in one line what you are doing before each step.

## Ground rules

- **Never ask the person to paste a password, token or client secret into the chat,** and never write one into a file in a project or repository. Sign-in happens in their browser; secrets are typed into the setup command in their own terminal.
- **Ask whether they want to launch and edit things or only look.** On the hosted sign-in page "Allow changes" is ticked by default: leave it ticked if they want to launch or edit, and tell them to untick it if they only want to look. For a local setup, answer the safety question the same way (read-only if they only want to look).
- Keep the person's permission prompt **on** for tools that change things.
- This project is unofficial and not made by Snap Inc.

## 1. Check whether it is already connected

Look for tools whose names start with `snap_`. If you have them, call `snap_ping`. If it answers, the connection works: skip to "Using it". If the tools are missing, or `snap_ping` reports "not connected", continue.

## 2. Choose: hosted or on their own computer

Ask one question: "Do you want the hosted connector (nothing to install, easiest), or to keep everything on your own computer?"

- **Hosted:** easiest. Works in Claude, Claude Code, Cursor and other apps that support remote MCP servers with sign-in. ChatGPT is designed for but not tested yet. The service keeps their Snapchat login token encrypted, and its operator holds the keys, so tell them to sign in only if they trust the operator.
- **Own computer:** needs Node.js 18 or newer. Nothing leaves the computer except calls to Snapchat. They need to create a Snapchat OAuth app, or use the shared login.

## 3a. Hosted

The address is `https://ads-mcp-remote.ads-mcp.workers.dev/mcp`.

- **Claude Code:** run `claude mcp add --transport http snapchat-ads https://ads-mcp-remote.ads-mcp.workers.dev/mcp`, then ask the person to type `/mcp` in Claude Code and choose **Authenticate**.
- **Cursor:** add to `~/.cursor/mcp.json` (merge into the existing `mcpServers`, keep their other servers):
  ```json
  { "mcpServers": { "snapchat-ads": { "url": "https://ads-mcp-remote.ads-mcp.workers.dev/mcp" } } }
  ```
  Then the person clicks **Connect** when Cursor shows "Needs authentication".
- **Claude (app or web):** you cannot do this for them. Tell them: Settings, Connectors, **Add custom connector**, name `MCP for Snapchat Ads`, paste the address, press Connect.
- **ChatGPT:** you cannot do this for them. Point them to https://github.com/Usame794/snapchat-ads-mcp/blob/main/docs/chatgpt.md and say it is untested.

Then the person presses **Connect**, signs in with the Snapchat login they use for Ads Manager, and finishes in one tab within a few minutes. On the sign-in page "Allow changes" is ticked by default: leave it ticked if they want to launch or edit, and untick it if they only want to look. It cannot be changed later without removing the connector and signing in again.

## 3b. On their own computer

1. Check `node --version` (18 or newer). If missing, tell the person to install Node.js from nodejs.org.
2. Tell the person to run this **in their own terminal** (it asks for secrets, so do not run it for them):
   ```
   npx -y ads-mcp-for-snapchat setup
   ```
   They choose **1. Shared login** (easiest, no OAuth app) or their own OAuth app, log in with Snapchat in the browser, pick the ad account, and answer the safety question (read-only if they only want to look, otherwise allow changes).
3. Add the server to their app. Claude Code is added by `setup`. For others merge this into their config, keeping their other servers:
   - Cursor `~/.cursor/mcp.json`, Gemini CLI `~/.gemini/settings.json`, Windsurf `~/.codeium/windsurf/mcp_config.json`, Claude Desktop `claude_desktop_config.json`:
     ```json
     { "mcpServers": { "snapchat-ads": { "command": "npx", "args": ["-y", "ads-mcp-for-snapchat"] } } }
     ```
   - VS Code `.vscode/mcp.json` (uses `servers`): `{ "servers": { "snapchat-ads": { "type": "stdio", "command": "npx", "args": ["-y", "ads-mcp-for-snapchat"] } } }`
   - Codex `~/.codex/config.toml`: `[mcp_servers.snapchat-ads]` with `command = "npx"` and `args = ["-y", "ads-mcp-for-snapchat"]`
4. Ask them to restart the app, then check with `npx -y ads-mcp-for-snapchat verify` in a terminal (read-only; it lists what works).

## 4. Check it works

Call `snap_start_here`, then `snap_ping`. Tell the person in one sentence what you see (which ad account, read-only or not).

## If something fails

| Problem | What to do |
|---|---|
| Sign-in page says "start again", or expired | The sign-in only works for about 10 minutes in the tab it opened in. Remove the connector, add it again, and finish in one tab. |
| "Not connected to Snapchat" | Remove the connector and add it again to sign in again. |
| Tools missing after connecting | Start a new chat so the app loads the tool list. |
| "Not approved" page | The operator limits who can sign in. Send the operator the code shown on that page. |
| A change is refused | Read the message: it says which rule applied. Do not work around it. |

## Using it

- Start with `snap_start_here`, then ask in plain words: "How is my account doing this week?" (`snap_dashboard`), "Which ad squads are not spending, and why?" (`snap_delivery_check`), "Is my billing healthy?" (`snap_billing_check`).
- To find something by name use `snap_find`. Use campaign, ad squad and ad account names, not ids, when talking to the person.
- **Every change is two steps:** call the tool without `confirm` to get a preview, show it in one or two lines, and only after the person says yes call again with `confirm=true` and the `approval_token`. New things are created **paused**. Never delete without the person typing the exact name.
- Say what an error means in plain words. Never invent numbers or ids.
- The full tool list and ad formats: https://github.com/Usame794/snapchat-ads-mcp/blob/main/README.md
