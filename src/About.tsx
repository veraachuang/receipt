import { Link } from 'react-router-dom'
import { Icon, Logo } from './ui'
export function About() {
  return <div className="about"><header><Logo h={26} /><Link className="rbtn" to="/">Start the demo</Link></header>
    <section className="ahero"><h1>AI agents can shop for you. Receipt makes sure the order is right before you pay.</h1><p>When an AI agent tries to check out, the store pauses the order and asks the real shopper to approve it. The store keeps proof that they did.</p></section>
    <section className="plain3"><div><h3>The problem</h3><p>You ask an agent for men's size 10. It buys women's size 12 and says it got it right. You dispute the charge, and the store pays for a mistake it didn't make.</p></div><div><h3>What Receipt does</h3><p>It shows you the store's actual cart on your phone. You tick the colour, size, quantity and price, then approve with Face ID.</p></div><div><h3>Why stores pay for it</h3><p>Wrong orders get caught before they ship. If there's a chargeback, the store has a signed record of exactly what you approved.</p></div></section>
    <section className="flow"><h2>How Receipt works for your store</h2><p className="sub">Every AI-agent order is checked and approved by a real customer before you charge or ship.</p>
      <div className="lanes">
        <div className="lane"><h4><Icon n="bag" s={16} />Shopper's AI agent</h4><Step n="01" t="Agent builds the cart">Muse picks the item, colour, size and quantity on your site.</Step></div>
        <div className="lane hot"><h4><Icon n="store" s={16} />Your store · checkout</h4><Step n="02" t="Checkout pauses">Receipt holds the order. Nothing is charged yet.</Step><Step n="06" t="Order goes through" c="green">Charge and ship as usual. The order is covered by Receipt.</Step></div>
        <div className="lane"><h4><img src="/mark.svg" alt="" height={18} />Receipt</h4><Step n="03" t="Confirmation request">Sends the exact order to the customer's phone.</Step><Step n="05" t="Signed approval">A yes, a timestamp and a record ID come back to your checkout.</Step></div>
        <div className="lane"><h4><Icon n="phone" s={16} />Customer's phone</h4><Step n="04" t="Customer approves" c="orange">They check each detail and confirm with Face ID.</Step><Step t="Or asks for a fix">The agent corrects the cart and the customer checks again.</Step></div>
      </div>
      <div className="dark"><div><small>If a dispute comes in later</small><h3>Pull the record instead of arguing over what was ordered.</h3></div><ul><li><Icon n="check" s={18} />A real person approves every agent order</li><li><Icon n="check" s={18} />Wrong size, colour or quantity caught before you ship</li><li><Icon n="check" s={18} />Signed evidence ready for any chargeback</li></ul></div>
    </section></div>
}
const Step = ({ n, t, c = '', children }: { n?: string; t: string; c?: string; children: string }) => <div className={'step ' + c}><b>{n && <code>{n}</code>}{t}</b><p>{children}</p></div>
