// Deleting a campaign, ad squad or ad (needs the exact name).
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { executeDelete, planDelete } from "../delete.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerRemove(ctx) {
  const { client, logFile, write } = ctx;

  write(
    "snap_delete",
    {
      description:
        "Permanently delete a campaign, ad squad, ad or audience. Heavily guarded: the item must be PAUSED (audiences excepted), must have spent nothing in the last 30 days, a campaign must have no ACTIVE ad squads, and you must pass confirm_name equal to its exact name. Cannot be undone. Previews (and shows any blockers) unless confirm=true.",
      shape: { entity: z.enum(["campaign", "adsquad", "ad", "segment"]), id: id(), confirm_name: z.string().optional().describe("Exact name of the item, copied from the preview") },
      destructive: true,
      // confirm_name is typed after reading the preview, so it is not part of what the approval is bound to.
      bind: ({ confirm_name, ...rest }) => rest,
    },
    async ({ entity, id: entityId, confirm_name }) => {
      const plan = await planDelete(client, { entity, id: entityId, confirmName: confirm_name });
      return {
        targets: [{ entity, obj: plan.obj }],
        state: { obj: plan.obj, children: plan.summary.will_also_remove ?? null },
        blocked: plan.blockers.length ? `Refusing to delete: ${plan.blockers.join("; ")}` : undefined,
        preview: { applied: false, dry_run: true, preview: plan.summary, note: plan.blockers.length ? "This cannot be deleted yet (see blocked_because)." : "Nothing was deleted. To delete, re-run with confirm=true, the approval_token and confirm_name set to the exact name." },
        execute: () => executeDelete({ client, entity, id: entityId, plan, logFile }),
      };
    },
  );
}
