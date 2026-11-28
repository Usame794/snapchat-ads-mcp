// Shared by the three cards. Talks to the chat app over postMessage using the MCP Apps protocol (2026-01-26): it starts with
// ui/initialize, receives the tool's input and result as notifications, and can call this server's tools through the app.
// Everything shown is written as text nodes (never as markup), because names in an ad account are untrusted text.
(function () {
  const pending = new Map();
  const handlers = {};
  const state = { ctx: {}, nextId: 1 };
  const post = (msg) => window.parent.postMessage(Object.assign({ jsonrpc: "2.0" }, msg), "*");
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = state.nextId++;
      pending.set(id, { resolve, reject });
      post({ id, method, params });
    });
  const notify = (method, params) => post({ method, params });

  // The theme: what the person picked with the Light/Dark button, else what the chat app says, else the system setting.
  // Cards keep no storage on purpose, so the choice lasts while this card is open.
  let chosen = null;
  const setTheme = (t) => document.documentElement.setAttribute("data-theme", t);
  const currentTheme = () => document.documentElement.getAttribute("data-theme") || (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  function addThemeButton() {
    if (document.getElementById("snap-theme")) return;
    const btn = document.createElement("button");
    btn.id = "snap-theme";
    btn.type = "button";
    const label = () => (currentTheme() === "dark" ? "Light mode" : "Dark mode");
    btn.textContent = label();
    btn.addEventListener("click", () => {
      chosen = currentTheme() === "dark" ? "light" : "dark";
      setTheme(chosen);
      btn.textContent = label();
    });
    document.body.append(btn);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addThemeButton);
  else addThemeButton();

  function applyContext(ctx) {
    if (!ctx) return;
    Object.assign(state.ctx, ctx);
    // The chat app's own colors are not used (they can be light inside a dark chat); only its light/dark choice is.
    if ((ctx.theme === "light" || ctx.theme === "dark") && !chosen) {
      setTheme(ctx.theme);
      const b = document.getElementById("snap-theme");
      if (b) b.textContent = ctx.theme === "dark" ? "Light mode" : "Dark mode";
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const m = event.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id !== undefined && m.method === undefined) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message || "Request failed"));
      else p.resolve(m.result);
      return;
    }
    if (!m.method) return;
    if (m.method === "ui/notifications/host-context-changed") applyContext(m.params);
    const handler = handlers[m.method];
    try {
      if (handler) handler(m.params);
    } catch (e) {
      console.error(e);
    }
    if (m.id !== undefined) post({ id: m.id, result: {} }); // the host asked something (ping, teardown): answer it
  });

  function resize() {
    notify("ui/notifications/size-changed", { height: Math.ceil(document.documentElement.scrollHeight) });
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === "class") node.className = attrs[k];
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) node.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    }
    for (const c of children.flat(Infinity)) if (c !== undefined && c !== null && c !== false) node.append(c.nodeType ? c : document.createTextNode(String(c)));
    return node;
  }
  const num = (n, d) => (n === null || n === undefined || Number.isNaN(Number(n)) ? "n/a" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d === undefined ? 2 : d }));
  const textOf = (r) => ((r && r.content) || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  // The data of a tool result: structuredContent when the app sent it, otherwise the JSON text.
  const dataOf = (r) => {
    if (r && r.structuredContent) return r.structuredContent;
    try {
      return JSON.parse(textOf(r));
    } catch {
      return null;
    }
  };

  function connect(on) {
    Object.assign(handlers, on || {});
    request("ui/initialize", { protocolVersion: "2026-01-26", appInfo: { name: "Ads MCP for Snapchat", version: "1" }, appCapabilities: {} })
      .then((res) => {
        applyContext(res && res.hostContext);
        notify("ui/notifications/initialized", {});
        if (handlers.ready) handlers.ready(state.ctx);
      })
      .catch((e) => handlers.error && handlers.error(e));
    if (window.ResizeObserver) new ResizeObserver(resize).observe(document.body);
  }

  // Money in the account's currency: whole amounts stay whole; KWD, BHD, OMR and JOD keep their 3 decimals.
  const THREE = { KWD: 1, BHD: 1, OMR: 1, JOD: 1 };
  const money = (n, cur) => {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "n/a";
    const d = cur && THREE[cur] ? 3 : 2;
    return Number(n).toLocaleString(undefined, { maximumFractionDigits: d }) + (cur ? " " + cur : "");
  };
  // Calls a tool and returns { ok, data, text }. Every change still goes through the server's preview and approval token.
  const run = async (name, args) => {
    const r = await request("tools/call", { name, arguments: args || {} });
    return { ok: !(r && r.isError), data: dataOf(r), text: textOf(r) };
  };

  // Posts a message into the chat as if the person had typed it (MCP Apps ui/message), so Claude answers in its own reply. Rejects when
  // the chat app does not support it or does not answer, so the caller can fall back to showing the result in the card.
  const sendMessage = (text) =>
    new Promise((resolve, reject) => {
      const id = state.nextId++;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("The chat app did not answer.")); }, 5000);
      pending.set(id, { resolve: (r) => { clearTimeout(timer); resolve(r); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      post({ id, method: "ui/message", params: { role: "user", content: [{ type: "text", text: String(text) }] } });
    });

  window.snapApp = {
    money,
    run,
    sendMessage,
    connect,
    el,
    num,
    textOf,
    dataOf,
    resize,
    call: (name, args) => request("tools/call", { name, arguments: args || {} }),
    get ctx() {
      return state.ctx;
    },
  };
})();
