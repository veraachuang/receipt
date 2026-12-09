// Fills the Shopify store with the Calame jewelry catalogue (from ../Valangin/content/jewelry.ts), so the Shopify
// storefront sells the same pieces as the Calame demo site. Safe to run again: products are matched by handle.
//   node scripts/seed-calame.mjs <public URL of the Calame site, for photos>
// Uses the app's offline token for the store in prisma/dev.sqlite (installed through the Receipt app).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const site = (process.argv[2] ?? "").replace(/\/$/, "");
if (!site.startsWith("https://")) throw new Error("Pass the public https URL of the Calame site, for product photos.");
const [shop, token] = execFileSync("sqlite3", ["-separator", "|", here + "prisma/dev.sqlite", "select shop, accessToken from Session where isOnline=0 limit 1;"]).toString().trim().split("|");
if (!token) throw new Error("No offline session: install the app on the store first.");

const { jewels, METALS, CATEGORIES } = await import(here + "../Valangin/content/jewelry.ts");
const { policies } = await import(here + "../Valangin/content/policies.ts").catch(() => ({ policies: { engraving: { priceCents: 4500 } } }));
const ENGRAVING = policies.engraving.priceCents;

async function gql(query, variables = {}) {
  const r = await fetch(`https://${shop}/admin/api/2026-07/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 500));
  return j.data;
}
const fail = (r, what) => { const e = r?.userErrors?.[0]; if (e) throw new Error(`${what}: ${e.field?.join(".") ?? ""} ${e.message}`); };

const pubs = (await gql(`{ publications(first: 10) { nodes { id name } } }`)).publications.nodes;
const online = pubs.find((p) => p.name === "Online Store");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (c) => (c / 100).toFixed(2);
const sizeName = (j, v) => (j.sizes.kind === "ring" ? String(v) : `${(v / 10).toFixed(1)} in`);

for (const j of jewels) {
  const engr = j.engraving;
  const cat = CATEGORIES.find((c) => c.slug === j.category);
  const metals = j.metals.map((m) => ({ ...m, label: METALS[m.code].label }));
  const options = [{ name: "Metal", values: metals.map((m) => ({ name: m.label })) }];
  const sizeOpt = j.sizes ? (j.sizes.kind === "ring" ? "Ring size" : "Length") : null;
  if (sizeOpt) options.push({ name: sizeOpt, values: j.sizes.values.map((v) => ({ name: sizeName(j, v) })) });
  const variants = [];
  for (const m of metals) for (const v of j.sizes ? j.sizes.values : [null]) {
    const optionValues = [{ optionName: "Metal", name: m.label }];
    if (v != null) optionValues.push({ optionName: sizeOpt, name: sizeName(j, v) });
    variants.push({
      optionValues,
      sku: `${j.code}.${m.code}${v != null ? "." + v : ""}`,
      price: money(m.priceCents), // engraving is a separate $45 line (the "engraving" product), as on the Calame site
      inventoryItem: { tracked: false },
      inventoryPolicy: "CONTINUE",
    });
  }
  const files = metals
    .filter((m) => existsSync(`${here}../Valangin/public/images/jewels/${j.code}.${m.code}.jpg`))
    .map((m) => ({ originalSource: `${site}/images/jewels/${j.code}.${m.code}.jpg`, alt: `${j.name} in ${m.label}`, contentType: "IMAGE" }));
  const descriptionHtml = [
    `<p>${esc(j.why)}</p>`,
    ...(j.story ?? []).map((p) => `<p>${esc(p)}</p>`),
    engr ? `<p><strong>Engraving.</strong> Up to ${engr.lines} line${engr.lines > 1 ? "s" : ""} of ${engr.charactersPerLine} characters, ${esc(engr.where)}, $${ENGRAVING / 100}. Engraved pieces are made to order and can’t be returned.</p>` : "",
    `<ul>${(j.details ?? []).map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join("")}</ul>`,
    j.care ? `<p><em>Care:</em> ${esc(j.care)}</p>` : "",
  ].join("");

  const existing = (await gql(`query($h: String!) { productByHandle(handle: $h) { id } }`, { h: j.slug }).catch(() => ({}))).productByHandle;
  const input = {
    ...(existing ? { id: existing.id } : {}),
    title: j.name, handle: j.slug, vendor: "Calame", productType: cat?.name ?? j.category, status: "ACTIVE",
    tags: [j.category, ...(engr ? ["engravable", `engrave-lines-${engr.lines}`, `engrave-chars-${engr.charactersPerLine}`] : [])],
    descriptionHtml, productOptions: options, variants, ...(existing ? {} : { files }),
    // What the Calame theme shows: the one-line why, the story, the details sheet and the engraving rules.
    metafields: [
      { namespace: "calame", key: "code", type: "single_line_text_field", value: j.code },
      { namespace: "calame", key: "why", type: "multi_line_text_field", value: j.why },
      { namespace: "calame", key: "story", type: "json", value: JSON.stringify(j.story ?? []) },
      { namespace: "calame", key: "details", type: "json", value: JSON.stringify(j.details ?? []) },
      { namespace: "calame", key: "care", type: "multi_line_text_field", value: j.care || " " },
      { namespace: "calame", key: "engraving", type: "json", value: JSON.stringify(engr ?? null) },
      { namespace: "calame", key: "swatches", type: "json", value: JSON.stringify(Object.fromEntries(metals.map((m) => [m.label, { short: METALS[m.code].short, swatch: METALS[m.code].swatch }]))) },
    ],
  };
  const r = await gql(`mutation($input: ProductSetInput!) { productSet(input: $input, synchronous: true) { product { id handle } userErrors { field message } } }`, { input });
  fail(r.productSet, j.name);
  const id = r.productSet.product.id;
  fail((await gql(`mutation($id: ID!, $p: [PublicationInput!]!) { publishablePublish(id: $id, input: $p) { userErrors { field message } } }`, { id, p: [{ publicationId: online.id }] })).publishablePublish, "Publish");
  console.log(`${existing ? "updated" : "created"}  ${j.name}  (${variants.length} variants, ${files.length} photos)  /products/${j.slug}`);
}

// Engraving: a $45 line added next to the piece when the shopper ticks "Engrave it" (like the Calame site's option).
{
  const existing = (await gql(`query($h: String!) { productByHandle(handle: $h) { id } }`, { h: "engraving" })).productByHandle;
  const r = await gql(`mutation($input: ProductSetInput!) { productSet(input: $input, synchronous: true) { product { id variants(first: 1) { nodes { id } } } userErrors { field message } } }`, {
    input: {
      ...(existing ? { id: existing.id } : {}), title: "Engraving", handle: "engraving", vendor: "Calame", productType: "Service", status: "ACTIVE",
      tags: ["service", "hidden"], descriptionHtml: "<p>Cut by hand with a graver in Valangin. Adds 5 business days.</p>",
      productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
      variants: [{ optionValues: [{ optionName: "Title", name: "Default Title" }], sku: "SV01", price: money(ENGRAVING), inventoryItem: { tracked: false, requiresShipping: false }, inventoryPolicy: "CONTINUE" }],
    },
  });
  fail(r.productSet, "Engraving");
  await gql(`mutation($id: ID!, $p: [PublicationInput!]!) { publishablePublish(id: $id, input: $p) { userErrors { message } } }`, { id: r.productSet.product.id, p: [{ publicationId: online.id }] });
  console.log(`${existing ? "updated" : "created"}  Engraving  $${ENGRAVING / 100}  (variant ${r.productSet.product.variants.nodes[0].id.split("/").pop()})`);
}

// One collection per category, filled automatically by product type, plus the main menu.
const cols = [];
for (const c of [{ slug: "jewelry", name: "All jewelry", line: "Rings, necklaces and bracelets, engraved by hand in Valangin.", all: true }, ...CATEGORIES]) {
  const found = (await gql(`query($h: String!) { collectionByHandle(handle: $h) { id } }`, { h: c.slug })).collectionByHandle;
  let id = found?.id;
  if (!id) {
    const r = await gql(`mutation($input: CollectionInput!) { collectionCreate(input: $input) { collection { id } userErrors { field message } } }`, {
      input: { title: c.name, handle: c.slug, descriptionHtml: `<p>${esc(c.line)}</p>`, ruleSet: c.all
        ? { appliedDisjunctively: true, rules: CATEGORIES.map((x) => ({ column: "TYPE", relation: "EQUALS", condition: x.name })) }
        : { appliedDisjunctively: false, rules: [{ column: "TYPE", relation: "EQUALS", condition: c.name }] } },
    });
    fail(r.collectionCreate, c.name);
    id = r.collectionCreate.collection.id;
  }
  await gql(`mutation($id: ID!, $p: [PublicationInput!]!) { publishablePublish(id: $id, input: $p) { userErrors { message } } }`, { id, p: [{ publicationId: online.id }] });
  if (!c.all) cols.push({ id, title: c.name });
  console.log(`collection  ${c.name}  /collections/${c.slug}`);
}
const menu = (await gql(`{ menus(first: 10) { nodes { id handle title } } }`)).menus.nodes.find((m) => m.handle === "main-menu");
if (menu) {
  const items = [{ title: "Home", type: "FRONTPAGE", url: "/" }, ...cols.map((c) => ({ title: c.title, type: "COLLECTION", resourceId: c.id }))];
  const r = await gql(`mutation($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) { menuUpdate(id: $id, title: $title, items: $items) { menu { id } userErrors { field message } } }`, { id: menu.id, title: menu.title, items });
  fail(r.menuUpdate, "Menu");
  console.log("menu  Home · " + cols.map((c) => c.title).join(" · "));
}
