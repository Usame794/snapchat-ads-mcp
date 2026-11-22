// Spike: can the real tool code run inside the Workers runtime, answering MCP over HTTP?
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { registerTools } from "../src/tools.js";
import { useAssets } from "../src/apps.js";
import assets from "./assets.generated.js";

useAssets(assets);

const fakeClient = { account: "spike", get: async () => ({}), request: async () => { throw new Error("spike: no Snapchat connection"); } };

export default {
  async fetch(req) {
    if (new URL(req.url).pathname !== "/mcp") return new Response("ads-mcp remote spike", { status: 200 });
    const server = new McpServer({ name: "ads-mcp-for-snapchat-remote", version: "0.0.0" });
    registerTools(server, fakeClient, { SNAP_READ_ONLY: "1" });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
};
