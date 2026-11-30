// Registers every tool (and the prompts and card pages) on an MCP server. The shared setup is built by createContext() in tools/context.js;
// each file in tools/ registers one area, in the order the tools have always been listed. finalizeMerges() runs last.
import { createContext } from "./tools/context.js";
import { registerConnect } from "./tools/connect.js";
import { registerLookup } from "./tools/lookup.js";
import { registerCatalogs } from "./tools/catalogs.js";
import { registerInsights } from "./tools/insights.js";
import { registerStatusAndBudget } from "./tools/status-and-budget.js";
import { registerCopyAndClone } from "./tools/copy-and-clone.js";
import { registerCreativesAndAds } from "./tools/creatives-and-ads.js";
import { registerSquadSettings } from "./tools/squad-settings.js";
import { registerLaunch } from "./tools/launch.js";
import { registerBulkAndAudiences } from "./tools/bulk-and-audiences.js";
import { registerLeadAndAppAds } from "./tools/lead-and-app-ads.js";
import { registerRemove } from "./tools/remove.js";
import { registerCards } from "./tools/cards.js";

export function registerTools(server, client, env = process.env, options = {}) {
  const ctx = createContext(server, client, env, options);
  registerConnect(ctx);
  Object.assign(ctx, registerLookup(ctx));
  Object.assign(ctx, registerCatalogs(ctx));
  registerInsights(ctx);
  registerStatusAndBudget(ctx);
  registerCopyAndClone(ctx);
  registerCreativesAndAds(ctx);
  registerSquadSettings(ctx);
  registerLaunch(ctx);
  registerBulkAndAudiences(ctx);
  registerLeadAndAppAds(ctx);
  registerRemove(ctx);
  registerCards(ctx);
  ctx.finalizeMerges();
}
