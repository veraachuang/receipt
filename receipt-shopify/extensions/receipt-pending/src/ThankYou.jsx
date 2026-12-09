import '@shopify/ui-extensions/preact';
import {render} from 'preact';

// Thank-you page: the order exists, but the card is only authorized and Receipt is waiting for the shopper.
export default async () => {
  render(<Pending />, document.body);
};

function Pending() {
  const total = shopify.cost?.totalAmount?.value;
  const amount = total ? shopify.i18n.formatCurrency(total.amount, {currency: total.currencyCode}) : '';
  return (
    <s-banner heading="Waiting for your approval" tone="warning">
      <s-stack gap="small-200">
        <s-text>
          Your order isn’t confirmed yet. Your card is authorized{amount ? ` for ${amount}` : ''}, not charged.
        </s-text>
        <s-text>
          We’ve texted you a link from Receipt. Open it on your phone, check each detail of this exact order, and
          approve it with Face ID. Nothing is charged, made or shipped until you do.
        </s-text>
        <s-text color="subdued">If something is wrong, tap “Something’s wrong” in the text instead and nothing is charged.</s-text>
      </s-stack>
    </s-banner>
  );
}
