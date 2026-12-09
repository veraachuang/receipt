/**
 * Receipt for Shopify. New orders are paused (card authorized, fulfillment on hold) and sent to Receipt, which
 * asks the shopper to approve the exact order on their phone. Receipt then calls back:
 * approved → capture the payment and release the hold; declined → void and cancel; sent back → keep holding.
 *
 * Needs, in this folder's .env: RECEIPT_URL (Receipt's private address) and RECEIPT_KEY (the key Receipt has).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import db from "./db.server";
import { unauthenticated } from "./shopify.server";

if (existsSync(".env")) process.loadEnvFile(".env");
const RECEIPT_URL = (process.env.RECEIPT_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const KEY = process.env.RECEIPT_KEY ?? "";

const same = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
export const receiptKeyOk = (req: Request) => !!KEY && same(req.headers.get("x-receipt-key") ?? "", KEY);

type Admin = { graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response> };
async function gql<T = any>(admin: Admin, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await admin.graphql(query, { variables });
  const j = (await res.json()) as { data?: T; errors?: unknown };
  if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 400));
  return j.data as T;
}
/** Throws the first userError a mutation returned, so callers fail loudly instead of reporting success. */
function check(result: { userErrors?: { message: string }[]; orderCancelUserErrors?: { message: string }[] } | null | undefined, what: string) {
  const e = result?.userErrors?.[0] ?? result?.orderCancelUserErrors?.[0];
  if (e) throw new Error(`${what}: ${e.message}`);
}

const cents = (m?: { shopMoney?: { amount?: string } } | null) => Math.round(Number(m?.shopMoney?.amount ?? 0) * 100);
const fmt = (c: number, cur: string) => `${cur === "USD" ? "$" : cur + " "}${(c / 100).toFixed(2)}`;

const ORDER = `#graphql
  query ReceiptOrder($id: ID!) {
    shop { name }
    order(id: $id) {
      id name displayFinancialStatus currencyCode tags
      customAttributes { key value }
      shippingAddress { name firstName address1 address2 city provinceCode zip countryCodeV2 }
      subtotalPriceSet { shopMoney { amount } }
      totalPriceSet { shopMoney { amount } }
      totalTaxSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      shippingLines(first: 5) { nodes { title discountedPriceSet { shopMoney { amount } } } }
      lineItems(first: 50) {
        nodes {
          title sku quantity
          image { url(transform: { maxWidth: 400 }) }
          variant { selectedOptions { name value } }
          customAttributes { key value }
          originalUnitPriceSet { shopMoney { amount } }
        }
      }
      transactions(first: 20) { id kind status gateway amountSet { shopMoney { amount currencyCode } } }
      fulfillmentOrders(first: 10) { nodes { id status } }
    }
  }`;

async function readOrder(admin: Admin, id: string) {
  const d = await gql(admin, ORDER, { id });
  if (!d.order) throw new Error("Order not found on Shopify.");
  return { shop: d.shop.name as string, o: d.order };
}

/** The order exactly as Shopify recorded it, in the shape Receipt shows the shopper. Amounts in cents and they add up. */
function cartOf(shop: string, o: any) {
  const cur = o.currencyCode as string;
  const lines = o.lineItems.nodes.map((l: any) => {
    const opts: [string, string][] = (l.variant?.selectedOptions ?? [])
      .filter((x: any) => x.name !== "Title" && x.value !== "Default Title")
      .map((x: any) => [x.name, x.value]);
    // Line item properties (engraving, gift note…). Keys starting with _ are hidden in Shopify too.
    for (const a of l.customAttributes ?? []) if (a.value && !a.key.startsWith("_")) opts.push([a.key, `“${a.value}”`]);
    return { sku: l.sku ?? "", item: l.title, options: opts, image: l.image?.url, qty: l.quantity, price: cents(l.originalUnitPriceSet) };
  });
  const subtotal = lines.reduce((n: number, l: any) => n + l.price * l.qty, 0);
  const charges: [string, number][] = [];
  const disc = cents(o.totalDiscountsSet);
  if (disc) charges.push(["Discount", -disc]);
  for (const s of o.shippingLines.nodes) charges.push([s.title || "Shipping", cents(s.discountedPriceSet)]);
  const tax = cents(o.totalTaxSet);
  if (tax) charges.push(["Tax", tax]);
  const total = cents(o.totalPriceSet);
  const sum = charges.reduce((n, c) => n + c[1], subtotal);
  if (sum !== total) charges.push(["Adjustment", total - sum]); // e.g. a shipping discount counted twice: settle it in the open
  const a = o.shippingAddress;
  const auth = authorization(o);
  return {
    cart: {
      lines, subtotal, charges, total,
      delivery: o.shippingLines.nodes[0]?.title ?? "No shipping",
      address: a ? [a.name, a.address1, a.address2, `${a.city ?? ""} ${a.provinceCode ?? ""} ${a.zip ?? ""}`.trim(), a.countryCodeV2].filter(Boolean).join(", ") : "",
      terms: `You are charged only after you approve. Returns follow ${shop}'s policy`,
      payment: auth ? `Card via ${auth.gateway}, authorized, not charged` : `Already charged (${String(o.displayFinancialStatus).toLowerCase()})`,
    },
    customer: a?.firstName ?? a?.name?.split(" ")[0] ?? "Shopper",
    totalText: fmt(total, cur),
  };
}

/** The successful card authorization, if the store captures payments manually. */
function authorization(o: any) {
  const ok = (t: any) => t.status === "SUCCESS";
  const captured = o.transactions.some((t: any) => t.kind === "CAPTURE" && ok(t));
  return captured ? null : o.transactions.find((t: any) => t.kind === "AUTHORIZATION" && ok(t)) ?? null;
}

/** Who placed the order. Shopify can't tell; an agent may say so in a cart attribute ("Placed by" / "agent"). */
function placedBy(o: any, customer: string) {
  const a = (o.customAttributes ?? []).find((x: any) => /^(placed[ _-]?by|agent)$/i.test(x.key));
  return a?.value ? { kind: "agent", name: String(a.value).slice(0, 40) } : { kind: "person", name: customer };
}

const HOLD_FO = `#graphql
  mutation Hold($id: ID!, $hold: FulfillmentOrderHoldInput!) {
    fulfillmentOrderHold(id: $id, fulfillmentHold: $hold) { fulfillmentOrder { id status } userErrors { field message } }
  }`;
const RELEASE_FO = `#graphql
  mutation Release($id: ID!) {
    fulfillmentOrderReleaseHold(id: $id) { fulfillmentOrder { id status } userErrors { field message } }
  }`;
const TAG = `#graphql
  mutation Tag($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { field message } } }`;

/** Called from the orders/create webhook. Safe to call twice: Shopify retries webhooks. */
export async function pauseOrder(admin: Admin, shopDomain: string, orderId: string, orderNumber: number, ua: string) {
  const number = `SH-${orderNumber}`;
  if (await db.receiptHold.findUnique({ where: { number } })) return;
  const { shop, o } = await readOrder(admin, orderId);
  // Claim it first, so a retried webhook arriving meanwhile does nothing.
  await db.receiptHold.create({ data: { number, shop: shopDomain, orderId, orderName: o.name, k: "", status: "pausing" } });
  try {
    for (const fo of o.fulfillmentOrders.nodes.filter((f: any) => f.status === "OPEN"))
      check((await gql(admin, HOLD_FO, { id: fo.id, hold: { reason: "OTHER", reasonNotes: "Waiting for the shopper to approve this order with Receipt" } })).fulfillmentOrderHold, "Hold");
    const { cart, customer } = cartOf(shop, o);
    const res = await fetch(`${RECEIPT_URL}/internal/holds`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-receipt-key": KEY },
      body: JSON.stringify({ number, k: null, customer, merchant: shop, placedBy: placedBy(o, customer), userAgent: ua.slice(0, 300), cart }),
      signal: AbortSignal.timeout(20_000),
    });
    const r = (await res.json().catch(() => ({}))) as { k?: string; error?: string };
    if (!res.ok || !r.k) throw new Error(r.error ?? `Receipt answered ${res.status}`);
    await gql(admin, TAG, { id: orderId, tags: ["Receipt: waiting for shopper"] });
    await db.receiptHold.update({ where: { number }, data: { k: r.k, status: "held", detail: "Sent to the shopper for approval" } });
  } catch (e) {
    // The order stays on hold and uncaptured: nothing ships or is charged without an approval.
    await db.receiptHold.update({ where: { number }, data: { status: "failed", detail: String((e as Error).message).slice(0, 300) } });
    throw e;
  }
}

async function adminFor(hold: { shop: string }) {
  return (await unauthenticated.admin(hold.shop)).admin as unknown as Admin;
}

/** Receipt: the shopper approved this exact order. Capture the authorized amount and let it ship. */
export async function approve(number: string) {
  const hold = await db.receiptHold.findUnique({ where: { number } });
  if (!hold) return { ok: false, error: "No paused Shopify order with that number." };
  if (hold.status === "captured") return { ok: true, done: hold.detail };
  if (hold.status !== "held" && hold.status !== "changes_requested") return { ok: false, error: `The order is ${hold.status}.` };
  const admin = await adminFor(hold);
  const { o } = await readOrder(admin, hold.orderId);
  const auth = authorization(o);
  let done: string;
  if (auth) {
    const amount = auth.amountSet.shopMoney;
    const r = await gql(admin, `#graphql
      mutation Capture($input: OrderCaptureInput!) { orderCapture(input: $input) { transaction { id status } userErrors { field message } } }`,
      { input: { id: hold.orderId, parentTransactionId: auth.id, amount: amount.amount, currency: amount.currencyCode } });
    check(r.orderCapture, "Capture");
    if (r.orderCapture.transaction?.status !== "SUCCESS") throw new Error(`Capture ${String(r.orderCapture.transaction?.status).toLowerCase()}`);
    done = `Captured ${fmt(Math.round(Number(amount.amount) * 100), amount.currencyCode)} on Shopify order ${o.name} and released it to ship`;
  } else done = `Shopify order ${o.name} was already charged; released it to ship`;
  for (const fo of o.fulfillmentOrders.nodes.filter((f: any) => f.status === "ON_HOLD"))
    check((await gql(admin, RELEASE_FO, { id: fo.id })).fulfillmentOrderReleaseHold, "Release hold");
  await gql(admin, TAG, { id: hold.orderId, tags: ["Receipt: approved"] });
  await db.receiptHold.update({ where: { number }, data: { status: "captured", detail: done } });
  return { ok: true, done };
}

/** Receipt: the shopper declined (void and cancel) or sent it back (keep holding, note what is wrong). */
export async function answer(number: string, status: string, note: string) {
  const hold = await db.receiptHold.findUnique({ where: { number } });
  if (!hold) return { ok: false, error: "No paused Shopify order with that number." };
  const admin = await adminFor(hold);
  if (status === "changes_requested") {
    await gql(admin, `#graphql
      mutation Note($input: OrderInput!) { orderUpdate(input: $input) { userErrors { field message } } }`,
      { input: { id: hold.orderId, note: `Receipt: the shopper sent this order back: “${note}”` } });
    await gql(admin, TAG, { id: hold.orderId, tags: ["Receipt: shopper sent back"] });
    const done = `Kept Shopify order ${hold.orderName} on hold and uncharged; noted what the shopper said`;
    await db.receiptHold.update({ where: { number }, data: { status: "changes_requested", detail: done } });
    return { ok: true, done };
  }
  if (status !== "declined") return { ok: false, error: "Unknown answer." };
  if (hold.status === "cancelled") return { ok: true, done: hold.detail };
  const { o } = await readOrder(admin, hold.orderId);
  const auth = authorization(o);
  if (auth) {
    const v = await gql(admin, `#graphql
      mutation Void($id: ID!) { transactionVoid(parentTransactionId: $id) { transaction { id status } userErrors { field message } } }`, { id: auth.id });
    check(v.transactionVoid, "Void");
  }
  const cancel = (args: string) => gql(admin, `#graphql
    mutation Cancel($id: ID!) {
      orderCancel(orderId: $id, reason: CUSTOMER, restock: true, notifyCustomer: false, staffNote: "Declined by the shopper in Receipt"${args}) {
        job { id } orderCancelUserErrors { field message }
      }
    }`, { id: hold.orderId });
  // The refund argument changed across API versions; nothing was captured, so there is nothing to refund either way.
  const r = await cancel("").catch(() => cancel(", refund: false"));
  check(r.orderCancel, "Cancel");
  await gql(admin, TAG, { id: hold.orderId, tags: ["Receipt: declined"] });
  const done = `Voided the card authorization and cancelled Shopify order ${hold.orderName}. The shopper was not charged`;
  await db.receiptHold.update({ where: { number }, data: { status: "cancelled", detail: done } });
  return { ok: true, done };
}

export const holdsFor = (shop: string) => db.receiptHold.findMany({ where: { shop }, orderBy: { createdAt: "desc" }, take: 50 });
export const receiptConsole = () => RECEIPT_URL;
