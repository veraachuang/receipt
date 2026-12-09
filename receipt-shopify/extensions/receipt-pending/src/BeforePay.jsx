import '@shopify/ui-extensions/preact';
import {render} from 'preact';

// Above "Pay now": tells the shopper (or their agent) the order is confirmed on their phone before any charge.
export default async () => {
  render(<Notice />, document.body);
};

function Notice() {
  return (
    <s-banner tone="info">
      <s-text>
        You’ll get a text to confirm this exact order on your phone. Your card is only authorized now and is charged
        once you approve.
      </s-text>
    </s-banner>
  );
}
