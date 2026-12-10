// Connection: checking the login and choosing the ad account (hosted sign-in is separate).
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { brokerUrlFrom, startBrokerLogin } from "../broker.js";
import { envFile, setEnvValue } from "../env.js";
import { publicMe } from "../identity.js";
import { DEFAULT_REDIRECT, authorizeUrl, exchangeCode, extractCode, listAdAccounts, newState, pickAccount, scopeFor } from "../oauth.js";
import { describePolicy } from "../policy.js";
import { z } from "zod";
import { asResult, fail, id } from "./shared.js";

export function registerConnect(ctx) {
  const { cfg, client, humanApproval, policy, read, server } = ctx;

  read("snap_ping", { description: "Check the Snap credentials work, show who is authorized, and show the safety limits this server is running with." }, async () => {
    const me = await client.request("GET", "/me");
    return { ok: true, me: publicMe(me.me ?? me), ad_account: cfg.account ?? null, safety_limits: describePolicy(policy) };
  });

  // Connecting from inside the chat (Claude Desktop extension, no terminal). The Client ID and secret come from the app's
  // settings, never from the chat. The authorization code that passes through the chat is single-use, expires in minutes and
  // is useless without the secret. The refresh token is saved to the settings file and never returned.
  let pendingState = null;
  let pendingShared = null; // a shared login in progress: { link, token, error }
  server.registerTool(
    "snap_connect",
    {
      description:
        "Connect this server to a Snapchat ad account, from inside the chat. Step 1: call with no arguments; it returns a link for the person to open and approve. Step 2: the person pastes the address the browser landed on; call with redirected_url, and it saves access on this computer and lists the ad accounts. Step 3: call with ad_account_id to choose one, then the app must be restarted. Changes no ads.",
      inputSchema: z.object({ redirected_url: z.string().max(4000).optional(), ad_account_id: id().optional(), ad_account_name: z.string().min(1).max(100).optional().describe("Choose the ad account by (part of) its name instead of its id, for example: Zyros") }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ redirected_url, ad_account_id, ad_account_name }) => {
      try {
        if (ad_account_name && !ad_account_id) {
          const picked = pickAccount(await listAdAccounts(client), { name: ad_account_name });
          if (picked.candidates) return asResult({ ambiguous: true, matches: picked.candidates.map((a) => ({ id: a.id, name: a.name, currency: a.currency, organization: a.organization })), next: "More than one ad account matches. Ask the person which one, then call snap_connect with its ad_account_id (or a longer name)." });
          if (!picked.chosen) throw new Error(`No ad account of this login matches "${ad_account_name}". Call snap_connect with no arguments to list them.`);
          ad_account_id = picked.chosen.id;
        }
        const e = client.env;
        const file = envFile();
        // Changing which login or ad account this server acts on is a change like any other: once an ad account is set, read-only mode
        // refuses it, and with SNAP_HUMAN_APPROVAL=elicit the person is asked first (an instruction hidden in an ad name could
        // otherwise point the server at another account). The first connection, before any account is set, is always allowed.
        const guard = async (what) => {
          if (!cfg.account) return;
          if (policy.readOnly) throw new Error(`SNAP_READ_ONLY is on, so this server will not ${what}. Turn read-only off in the settings (or run setup) if you really want to switch.`);
          await humanApproval("snap_connect", { preview: { change: what } }, [], 0);
        };
        // The shared login: no Client ID or secret on this computer. The browser sends the sealed token to a listener this
        // server opens on 127.0.0.1, so nothing has to be pasted into the chat.
        const shared = !e.SNAP_CLIENT_SECRET ? brokerUrlFrom(e) : null;
        if (shared && !ad_account_id) {
          if (redirected_url) throw new Error("This connection uses the shared login: no address needs to be pasted. Open the link, log in, then call snap_connect again with no arguments.");
          if (pendingShared?.token) {
            const token = pendingShared.token;
            pendingShared = null;
            await guard("save a different Snapchat login");
            setEnvValue("SNAP_BROKER_URL", shared, file);
            setEnvValue("SNAP_REFRESH_TOKEN", token, file);
            e.SNAP_BROKER_URL = shared;
            e.SNAP_REFRESH_TOKEN = token;
            client.token = null;
            client.tokenExpiry = 0;
            const accounts = await listAdAccounts(client);
            return asResult({ step: 2, connected: true, saved_to: file, ad_accounts: accounts, next: accounts.length ? "Ask the person which ad account to use, then call snap_connect with its ad_account_id." : "This login sees no ad account. The account admin must add it first." });
          }
          if (pendingShared?.error) {
            const why = pendingShared.error;
            pendingShared = null;
            throw new Error(`The login did not finish: ${why}. Call snap_connect again to get a new link.`);
          }
          if (pendingShared) return asResult({ step: 1, waiting: true, link: pendingShared.link, tell_the_person: "Still waiting. Open the link, log in to Snapchat and click Continue. Then say so and call snap_connect again." });
          const login = await startBrokerLogin({ brokerUrl: shared });
          const entry = { link: login.url, token: null, error: null };
          pendingShared = entry;
          login.done.then((t) => (entry.token = t), (err) => (entry.error = String(err?.message ?? err)));
          return asResult({ step: 1, link: login.url, tell_the_person: "Open this link, log in to Snapchat and click Continue. The browser then says Connected. Tell me when that is done and I will call snap_connect again." });
        }
        if (!shared && (!e.SNAP_CLIENT_ID || !e.SNAP_CLIENT_SECRET)) {
          throw new Error("The Client ID and Client Secret are not set. Enter them in the extension's settings (Claude Desktop: Settings > Extensions > MCP for Snapchat Ads), or run: npx -y ads-mcp-for-snapchat setup");
        }
        const redirectUri = e.SNAP_REDIRECT_URI || DEFAULT_REDIRECT;
        if (ad_account_id) {
          const accounts = await listAdAccounts(client);
          const chosen = accounts.find((a) => a.id === ad_account_id);
          if (!chosen) throw new Error("That ad account is not one this login can see. Call snap_connect with redirected_url again to list them.");
          if (chosen.id !== cfg.account) await guard(`switch the ad account to ${chosen.name ?? chosen.id} (${chosen.id})`);
          setEnvValue("SNAP_AD_ACCOUNT_ID", chosen.id, file);
          if (/^[A-Z]{3}$/.test(chosen.currency ?? "")) setEnvValue("SNAP_ACCOUNT_CURRENCY", chosen.currency, file);
          return asResult({ ok: true, account: chosen, saved_to: file, next: "Quit and reopen the app (Claude Desktop: fully quit, then open it again), then call snap_ping. The account is fixed when the server starts, so a running server keeps its old account." });
        }
        if (!redirected_url) {
          pendingState = newState();
          return asResult({
            step: 1,
            link: authorizeUrl({ clientId: e.SNAP_CLIENT_ID, redirectUri, state: pendingState, scope: scopeFor(e) }),
            tell_the_person: "Open this link, log in to Snapchat and click Continue. The browser then shows an error page (that is normal). Copy the whole address from the address bar and paste it here.",
          });
        }
        if (!pendingState) throw new Error("Start with snap_connect without arguments to get a fresh link.");
        const token = await exchangeCode({ clientId: e.SNAP_CLIENT_ID, clientSecret: e.SNAP_CLIENT_SECRET, redirectUri, code: extractCode(redirected_url, pendingState), fetchImpl: client.fetch });
        pendingState = null;
        await guard("save a different Snapchat login");
        setEnvValue("SNAP_REFRESH_TOKEN", token, file);
        e.SNAP_REFRESH_TOKEN = token;
        client.token = null;
        client.tokenExpiry = 0;
        const accounts = await listAdAccounts(client);
        return asResult({ step: 2, connected: true, saved_to: file, ad_accounts: accounts, next: accounts.length ? "Ask the person which ad account to use, then call snap_connect with its ad_account_id." : "This login sees no ad account. The account admin must add it first." });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
