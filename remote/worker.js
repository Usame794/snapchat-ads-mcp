// Hosted version, spike stage. NOT safe to put online: there is no sign-in yet, so the user is taken from a header anyone can set.
// It refuses to run unless ALLOW_INSECURE_SPIKE=1, which only the local test setup sets.
export { UserSession } from "./user-session.js";

export default {
  async fetch(req, env) {
    if (env.ALLOW_INSECURE_SPIKE !== "1") return new Response("Not available", { status: 503 });
    const url = new URL(req.url);
    if (url.pathname !== "/mcp" && url.pathname !== "/dev/log" && url.pathname !== "/dev/read") return new Response("ads-mcp remote spike", { status: 200 });
    const userId = req.headers.get("x-spike-user") ?? "";
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(userId)) return new Response("Missing or invalid x-spike-user", { status: 400 });
    const stub = env.USER_SESSION.get(env.USER_SESSION.idFromName(userId));
    const headers = new Headers(req.headers);
    headers.set("x-user-id", userId);
    return stub.fetch(new Request(req, { headers }));
  },
};
