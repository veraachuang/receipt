import type { ActionFunctionArgs } from "react-router";
import { approve, receiptKeyOk } from "../receipt.server";

/** Receipt calls this once the shopper approves. Not for browsers: the Receipt key is required. */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (!receiptKeyOk(request)) return Response.json({ ok: false }, { status: 404 });
  const b = (await request.json().catch(() => null)) as { number?: unknown } | null;
  if (typeof b?.number !== "string") return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const r = await approve(b.number).catch((e) => ({ ok: false, error: String((e as Error).message).slice(0, 200) }));
  return Response.json(r, { status: r.ok ? 200 : 409 });
};
