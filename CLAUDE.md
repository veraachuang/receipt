# Receipt demo — project brief

Live demo for **Receipt**, a CSE 589 (UW) startup: "the merchant-side trust layer of agentic e-commerce."
Team: Priyal, Nico, Vera. Pitch deck: `Receipt_Pitch.pdf` (put a copy in this folder for reference).

## What Receipt does (from the deck)
When an AI shopping agent reaches a merchant's checkout, the merchant (via Receipt) pauses the order and sends
the shopper a review link. The shopper sees the **merchant's real final cart** (not the agent's summary),
confirms each detail, and approves with their device (Face ID / passcode). Receipt saves the approval, bound to
that exact cart version, with the merchant's order ID, so the merchant has evidence if a dispute/chargeback
happens. Merchant is the paying customer. Receipt does not judge user intent itself — it makes the real cart
impossible to skip (deck slide 08).

## Target end state (what Vera wants)
- **Runs on localhost** (`npm run dev`), not a hosted artifact.
- **Brand must match the Figma file** (pull tokens, type, spacing and assets via the Figma Dev Mode MCP server;
  don't eyeball the deck). Enable it in Figma: Preferences → Enable Dev Mode MCP Server.
- **Feels like a real Shopify-hosted storefront**: fictional merchant **Ridgeline Outfitters** (outdoor gear) —
  announcement bar, header/nav, hero, collection grid, product page with variant pickers, cart drawer, checkout
  where Receipt takes over. Use Ridgeline's own branding; do **not** use Shopify's logo/wordmark or clone
  Shopify's checkout branding. Open option: build on Shopify Hydrogen with mock data for genuine Shopify tech.
- Decide: does the demo open with the Muse agent chat, or start with the agent already on Ridgeline's site?

## Demo story (already decided)
1. Shopper (Alex M.) asks agent **Muse**: "I'm hiking the Dolomites next month. Get me Merrell Moab 3s, men's
   US 10 wide, in walnut."
2. Muse adds the **wrong variant** — Merrell Moab 3, **Women's US 12**, Walnut, $109.95 (cart v1). This mirrors
   the deck's opening (agent bought women's loafers size 12).
3. Ridgeline (with Receipt) pauses checkout → Receipt review sheet. Approval stays locked until every line
   (colour, size, quantity, price) is tapped; the wrong size line can't be confirmed.
4. Shopper taps **"Something's wrong. Tell Muse"** → Muse fixes it → cart v2: Men's US 10 Wide (2E). Ridgeline's
   price also rose $10 ($109.95 → $119.95) and Receipt flags it. Total $130.45 ($119.95 + $10.50 tax).
5. Shopper approves with **real device auth**: WebAuthn platform passkey (Touch ID / Face ID), challenge =
   SHA-256 of the cart v2 JSON, so the signature is bound to that cart. Fallback: "Use passcode" (simulated,
   and labelled as simulated in the record). Note: WebAuthn needs a secure context — localhost is fine.
6. Merchant dashboard (Receipt console): KPIs match deck slide — 1,338 agent orders (1,208 confirmed /
   83 declined / 47 expired), 90.3% confirmed, 76 mismatches caught, 41s median time to confirm, 4 of 4 disputes
   with a record; agents Muse 615 (96%), ShopPilot 375 (93%), Cartly 227 (81%, needs review), Other 121 (90%).
   Alex's order appears live (+1), plus the caught v1 mismatch row.
7. Click the order → approval record (fields from deck slide 07: order details, amount approved, terms shown,
   approval linkage, order linkage) + event timeline + "Copy evidence JSON" + "Simulate a chargeback" panel.

## Current state
`index.html` = working single-file prototype of the full flow (Muse chat → review sheet + passkey → dashboard +
evidence). Tested end to end in Chrome, no console errors. Styling is approximated from the deck, NOT the Figma.
Use it as the logic/behaviour reference; rebuild the UI from Figma.

## Not yet verified
Real Touch ID path was never tested on Vera's Mac (only the passcode fallback). Test on the presenting laptop;
first run saves a passkey named "Receipt demo".

## Suggested stack
Vite + React + TypeScript (or Next.js), Tailwind with tokens from Figma variables. Routes: `/` storefront,
`/products/merrell-moab-3`, `/checkout`, `/receipt/:id` (shopper review, phone-sized), `/admin` (merchant
console). Add a "Reset demo" control.
