import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { holdsFor } from "../receipt.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const holds = await holdsFor(session.shop);
  return { holds: holds.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })) };
};

const LABEL: Record<string, string> = {
  pausing: "Pausing", held: "Waiting for shopper", changes_requested: "Shopper sent back",
  captured: "Approved and charged", cancelled: "Declined, not charged", failed: "Could not send",
};

export default function Index() {
  const { holds } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Receipt">
      <s-section>
        <s-stack direction="inline" gap="base" alignItems="center">
          <s-box inlineSize="40px">
            <s-image src="/receipt-mark.svg" alt="Receipt" aspectRatio="54/70" objectFit="contain" />
          </s-box>
          <s-stack gap="none">
            <s-heading>Receipt</s-heading>
            <s-text color="subdued">The shopper confirms the real order before you charge it.</s-text>
          </s-stack>
        </s-stack>
      </s-section>
      <s-section heading="Set up Receipt">
        <s-paragraph>Three steps, once per store. After that every new order is paused and sent to the shopper on its own.</s-paragraph>
        <s-stack gap="base">
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="small-200">
              <s-heading>1. Permissions</s-heading>
              <s-paragraph>Done. Receipt can hold orders, capture or void the payment, and tag the order.</s-paragraph>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="small-200">
              <s-heading>2. Authorize at checkout, charge after approval</s-heading>
              <s-paragraph>
                In Payments, set Payment capture method to “Manually capture payment for orders”. The card is then only
                authorized at checkout, and Receipt charges it when the shopper approves.
              </s-paragraph>
              <s-link href="shopify://admin/settings/payments" target="_top">Open payment settings</s-link>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="small-200">
              <s-heading>3. Tell the shopper the order is waiting for them</s-heading>
              <s-paragraph>
                Shopify asks you to place app blocks on the thank-you page yourself. Open the editor, click Add app block,
                choose “Receipt pending approval”, then Save.
              </s-paragraph>
              <s-button variant="primary" href="shopify://admin/settings/checkout/editor?page=thank-you&context=apps" target="_top">
                Add the block to the thank-you page
              </s-button>
            </s-stack>
          </s-box>
        </s-stack>
      </s-section>
      <s-section heading="How it works">
        <s-paragraph>
          Each new order is paused: the card is authorized but not charged, and fulfillment is on hold. The shopper gets a
          text to check the exact order and approve it with Face ID. Approved orders are charged and released to ship;
          declined orders are voided and cancelled.
        </s-paragraph>
      </s-section>
      <s-section heading="Orders sent to Receipt">
        {holds.length === 0 ? (
          <s-paragraph>No orders yet. Place a test order in the store.</s-paragraph>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header>Order</s-table-header>
              <s-table-header>Status</s-table-header>
              <s-table-header>Detail</s-table-header>
              <s-table-header>Placed</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {holds.map((h) => (
                <s-table-row key={h.number}>
                  <s-table-cell>{h.orderName}</s-table-cell>
                  <s-table-cell>{LABEL[h.status] ?? h.status}</s-table-cell>
                  <s-table-cell>{h.detail}</s-table-cell>
                  <s-table-cell>{new Date(h.createdAt).toLocaleString()}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
