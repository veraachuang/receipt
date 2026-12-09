import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { pauseOrder } from "../receipt.server";

/** Every new order: hold fulfillment, keep the card uncaptured, and ask the shopper through Receipt. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);
  if (!admin) return new Response(); // app was uninstalled
  const p = payload as { admin_graphql_api_id: string; order_number: number; client_details?: { user_agent?: string } };
  // Answer Shopify at once (it expects a reply within seconds); the pause runs on.
  void pauseOrder(admin, shop, p.admin_graphql_api_id, p.order_number, p.client_details?.user_agent ?? "").catch((e) =>
    console.error(`Receipt: could not pause order ${p.order_number}:`, e),
  );
  return new Response();
};
