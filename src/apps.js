// MCP Apps: small interactive cards that some AI apps (Claude, ChatGPT and others) show inside the chat. Each card is one HTML page
// served as a `ui://` resource. A tool names its card in `_meta.ui.resourceUri`; apps that do not support cards ignore it and use
// the tool's text and data as before. The pages contain no network access (nothing is declared in the CSP) and write text with
// textContent only, so names that come from ads can never run as code.
import { readFileSync } from "node:fs";

export const UI_MIME = "text/html;profile=mcp-app";
// Chat apps keep a card page by its address, so a card that was redesigned but kept its address can go on showing the old page. Raise
// CARD_REVISION whenever a card page, the shared theme or the bridge changes, and every card gets a new address.
export const CARD_REVISION = 9;
const uri = (name) => `ui://snap-ads/${name}-r${CARD_REVISION}`;
export const APP_URIS = {
  dashboard: uri("dashboard"),
  board: uri("board"),
  preview: uri("preview"),
  history: uri("history"),
  setup: uri("setup"),
  advice: uri("advice"),
  start: uri("start"),
  report: uri("report"),
  score: uri("score"),
  impact: uri("impact"),
};
// Which tool shows which card. Every tool that previews a change (it has `confirm`) shows the preview card.
export const APP_TOOLS = { snap_report: APP_URIS.report, snap_optimization_score: APP_URIS.score, snap_change_impact: APP_URIS.impact, snap_dashboard: APP_URIS.dashboard, snap_campaign_board: APP_URIS.board, snap_change_history: APP_URIS.history, snap_setup_check: APP_URIS.setup, snap_budget_advice: APP_URIS.advice, snap_start_here: APP_URIS.start };

// The card pages come from the apps/ folder. A hosted build has no folder: it hands the same pages over as text with useAssets().
let assets = null;
export function useAssets(map) {
  assets = map;
  bridge = null;
  theme = null;
}
const read = (name) => {
  if (assets) {
    if (typeof assets[name] !== "string") throw new Error(`Card page missing: ${name}`);
    return assets[name];
  }
  return readFileSync(new URL(`./apps/${name}`, import.meta.url), "utf8");
};
let bridge = null;
// Claude shows a card from a stable sandbox address that depends on the server's own web address (hosted servers only). A hosted build
// computes it once and hands it over here; the local build never sets it.
let appDomain = null;
export const useAppDomain = (domain) => { appDomain = domain || null; };
let theme = null;
export const pageFor = (file) => {
  bridge ??= read("bridge.js");
  theme ??= read("theme.css");
  // The shared look goes last in the page so it wins over each card's own defaults.
  return read(file).replace("</head>", () => `<style>\n${theme}\n</style>\n</head>`).replace("<!--BRIDGE-->", () => `<script>\n${bridge}\n</script>`);
};

export function uiMeta(uri) {
  // `ui/resourceUri` is the older spelling, kept so older hosts still find the card.
  return { ui: { resourceUri: uri }, "ui/resourceUri": uri };
}

export function registerApps(server) {
  const pages = [
    ["snap-ads-dashboard", APP_URIS.dashboard, "dashboard.html", "Account dashboard: spend, ROAS, purchases and pacing, with a 7, 14 or 30 day switch."],
    ["snap-ads-board", APP_URIS.board, "board.html", "Campaign list with pause and resume buttons that go through the usual preview and approval."],
    ["snap-ads-preview", APP_URIS.preview, "preview.html", "Preview of a change, with an Apply button that uses the approval token, and Undo after it is applied."],
    ["snap-ads-history", APP_URIS.history, "history.html", "Change history with before and after values and Undo buttons that go through the usual preview and approval."],
    ["snap-ads-setup", APP_URIS.setup, "setup.html", "Connection and safety checklist with how to fix anything missing."],
    ["snap-ads-advice", APP_URIS.advice, "advice.html", "Budget suggestions to tick and apply together; each still previews and uses its approval token."],
    ["snap-ads-report", APP_URIS.report, "report.html", "Report as a chart: day by day, hour of day, this period against the one before, or spend by ad squad, ad or audience."],
    ["snap-ads-score", APP_URIS.score, "score.html", "Optimization score from 0 to 100 with the points each area lost, the ad squads that cost them and the tool that fixes each."],
    ["snap-ads-impact", APP_URIS.impact, "impact.html", "Did a change help? The days after a change against the days before, with the verdict, the numbers and any other changes in the same period."],
    ["snap-ads-start", APP_URIS.start, "start.html", "First-run guide: connection, ad account, and one-tap first wins with a progress bar."],
  ];
  for (const [name, uri, file, description] of pages) {
    server.registerResource(name, uri, { description, mimeType: UI_MIME }, async () => ({ contents: [{ uri, mimeType: UI_MIME, text: pageFor(file), _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] }, ...(appDomain ? { domain: appDomain } : {}) } } }] }));
  }
}
