[Back to the README](../README.md)

# Using the hosted connector in ChatGPT (not tested yet)
ChatGPT can add a remote MCP server by its address. The menu names change from version to version, so look for the closest match. You need a ChatGPT plan that allows custom connectors (the paid plans; an organization admin may have to allow it on Business and Enterprise).
1. Open **Settings**, then **Apps** (called **Connectors** in some versions), then **Advanced settings**, and turn on **Developer mode**.
2. Choose **Create** (or **Add a custom app / connector**), and fill in:
   - **Name:** `MCP for Snapchat Ads`
   - **MCP server URL:** `https://ads-mcp-remote.ads-mcp.workers.dev/mcp`
   - **Authentication:** **OAuth** (it registers itself automatically; leave any client ID and secret empty)
3. Tick the box that says you trust the application, and press **Create**. ChatGPT sends you to the sign-in page: sign in with Snapchat and finish within a few minutes, in one tab. Changes stay off unless you tick "allow changes" there.
4. In a **new chat**, open the **+** menu, choose **Developer mode** (or **More**), and switch on **MCP for Snapchat Ads**. Then ask: "Use snap_start_here".

This server works with ChatGPT's standard sign-in as far as we can check (the discovery and registration pages are tested), but **nobody has run it in ChatGPT yet**. If a step fails, please open an issue with the exact words ChatGPT shows. Cards may not appear in ChatGPT; every answer also arrives as text.
