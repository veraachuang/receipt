import type { ActionFunctionArgs } from "react-router";
import { answer, receiptKeyOk } from "../receipt.server";

/** Receipt calls this when the shopper declines or sends the order back. */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (!receiptKeyOk(request)) return Response.json({ ok: false }, { status: 404 });
  const b = (await request.json().catch(() => null)) as { number?: unknown; status?: unknown; note?: unknown } | null;
  if (typeof b?.number !== "string" || typeof b.status !== "string") return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const r = await answer(b.number, b.status, String(b.note ?? "").slice(0, 300)).catch((e) => ({ ok: false, error: String((e as Error).message).slice(0, 200) }));
  return Response.json(r, { status: r.ok ? 200 : 409 });
};
