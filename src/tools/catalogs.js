// Catalog ads: product sets and dynamic templates.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { TEMPLATE_LAYOUTS, TEMPLATE_TEXT_FIELDS, buildDynamicTemplate, buildProductSet, describeFilter } from "../catalog-ads.js";
import { listCatalogs, listProductSets } from "../readers.js";
import { SnapClient } from "../snap.js";
import { z } from "zod";
import { ListResult, id } from "./shared.js";

export function registerCatalogs(ctx) {
  const { PAGING, account, client, read, write } = ctx;

  // A catalog belongs to an organization, not to an ad account. Only catalogs of the configured account's organization are used.
  const accountOrg = async () => {
    const org = (await client.request("GET", `/adaccounts/${account()}`)).adaccounts?.[0]?.adaccount?.organization_id;
    if (!org) throw new Error("Cannot tell which organization the ad account belongs to; refusing to use a catalog.");
    return org;
  };
  const ownCatalog = async (catalogId) => {
    const catalog = await client.getEntity("catalog", catalogId);
    if (catalog.organization_id !== (await accountOrg())) throw new Error(`Catalog ${catalogId} belongs to another organization, not the configured ad account's; refusing to use it.`);
    return catalog;
  };

  // A product set id given directly (for a creative) must be one of this organization's: it is looked up in its catalogs.
  const ownProductSet = async (setId) => {
    for (const c of await listCatalogs(client, await accountOrg())) if ((await listProductSets(client, c.id)).some((s) => s.id === setId)) return c;
    throw new Error(`Product set ${setId} is not in any catalog of this ad account's organization; refusing to use it.`);
  };

  read(
    "snap_list_dynamic_templates",
    { description: "List the ad account's dynamic templates (how products are laid out in catalog ads), read-only. Use an id as dynamic_template_id in snap_create_creative.", shape: { limit: z.number().int().min(1).max(200).default(50), ...PAGING } },
    async ({ limit, offset, response_format }) => {
      const { items, complete } = await client.listPaged(`/adaccounts/${account()}/dynamic_templates`, "dynamic_template");
      const rows = items.map((t) => ({ id: t.id, name: t.name, layout: t.layout, text_fields: t.text_fields }));
      return new ListResult(rows, [...(complete ? [] : ["The list is INCOMPLETE; more templates exist that are not included."]), ...(rows.length > limit && offset === 0 ? [`${rows.length} templates; showing the first ${limit}.`] : [])], { limit, offset, incomplete: !complete, format: response_format });
    },
  );

  write(
    "snap_create_product_set",
    {
      description:
        "Create a product set in a catalog: a group of products chosen by a filter, for catalog ads. The filter uses Snap's rules, e.g. {\"AVAILABILITY\": {\"EQ\": \"IN_STOCK\"}} or {\"AND\": [{\"PRICE_AMOUNT\": {\"GT\": \"15.50\"}}, {\"BRAND\": {\"IS_ANY\": [\"a\", \"b\"]}}]}. Each attribute once, one AND/OR, up to 10 rules; ID lists up to 1000, other lists up to 15. At most 50 sets per catalog. Delivers nothing by itself. Previews unless confirm=true.",
      shape: { catalog_id: id(), name: z.string().min(3).max(255), filter: z.record(z.string(), z.unknown()).describe("Snap product set filter") },
      repeatGuard: true,
    },
    async ({ catalog_id, name, filter }) => {
      const set = buildProductSet({ name, filter });
      const catalog = await ownCatalog(catalog_id);
      const existing = await listProductSets(client, catalog_id);
      if (existing.some((s) => s.name === set.name)) throw new Error(`The catalog already has a product set named "${set.name}". Choose another name.`);
      if (existing.length >= 50) throw new Error("This catalog already has 50 product sets, Snap's maximum.");
      return {
        targetIds: [catalog_id],
        state: { sets: existing.map((s) => s.id).sort() },
        preview: { applied: false, dry_run: true, would_create: { in_catalog: catalog.name, name: set.name, rule: describeFilter(set.filter), filter: set.filter }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const data = await client.request("POST", `/catalogs/${catalog_id}/product_sets`, { body: { product_sets: [set] } });
          const [created] = SnapClient.unwrap(data, "product_set");
          if (!created?.id) throw new Error("Snap did not return an id for the new product set");
          return { applied: true, product_set_id: created.id, name: created.name };
        },
      };
    },
  );

  write(
    "snap_create_dynamic_template",
    {
      description: `Create a dynamic template: the layout and the (up to two) text fields shown with each product in catalog ads. Layout: ${TEMPLATE_LAYOUTS.join(", ")}. Text fields: ${TEMPLATE_TEXT_FIELDS.join(", ")}. Delivers nothing by itself. Previews unless confirm=true.`,
      shape: { name: z.string().min(1).max(375), layout: z.enum(TEMPLATE_LAYOUTS).default("AUTOMATIC"), text_fields: z.array(z.enum(TEMPLATE_TEXT_FIELDS)).max(2).default(["title", "price"]), background_color: z.string().optional().describe("Hex colour such as #FFFFFF") },
      repeatGuard: true,
    },
    async ({ name, layout, text_fields, background_color }) => {
      const obj = buildDynamicTemplate({ adAccountId: account(), name, layout, textFields: text_fields, backgroundColor: background_color });
      return {
        preview: { applied: false, dry_run: true, would_create: { name: obj.name, layout: obj.layout, text_fields: obj.text_fields, background_color: obj.background_color ?? "default" }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => ({ applied: true, dynamic_template_id: (await client.createEntity("dynamic_template", obj)).id }),
      };
    },
  );
  return { accountOrg, ownProductSet, ownCatalog };
}
