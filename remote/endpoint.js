// People often paste the Worker address without "/mcp". A browser visit to "/" still gets the home page, but an MCP request
// (a POST or DELETE, or a GET that asks for an event stream) sent to "/" is treated as a request to /mcp, so both addresses work.
export function isMcpRequestAtRoot(method, pathname, accept = "") {
  if (pathname !== "/") return false;
  const m = String(method).toUpperCase();
  return m === "POST" || m === "DELETE" || (m === "GET" && /text\/event-stream/i.test(accept));
}

export function aliasMcpRoot(req) {
  const url = new URL(req.url);
  if (!isMcpRequestAtRoot(req.method, url.pathname, req.headers.get("accept") ?? "")) return req;
  url.pathname = "/mcp";
  return new Request(url, req);
}
