// Starts a demo storefront (private, port 3300) and Receipt in front of it (port 8787).
// STORE=thessel (default): the furniture store, production build.
// STORE=calame: the jewelry store in ../Valangin, run with `next dev` (its production build prerenders
// about a thousand watch images and takes minutes). DEV=1 runs either store in dev mode.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
const STORES = {
  thessel: { dir: '../thessel/', env: '.env', merchant: 'Thessel', currency: 'GBP', need: { BACKOFFICE_PASSWORD: 16, SANDBOX_SECRET: 32, RECEIPT_KEY: 32 }, dev: false },
  calame: { dir: '../Valangin/', env: '.env.local', merchant: 'Calame', currency: 'USD', data: 'data/calame', need: { BACKOFFICE_PASSWORD: 16, SESSION_SECRET: 32, RECEIPT_KEY: 32 }, dev: true },
}
const store = STORES[(process.env.STORE ?? 'thessel').toLowerCase()]
if (!store) throw new Error(`Unknown STORE. Use one of: ${Object.keys(STORES).join(', ')}`)
const dir = new URL(store.dir, import.meta.url).pathname, env = dir + store.env, port = process.env.PORT ?? '8787'
let t = existsSync(env) ? readFileSync(env, 'utf8') : ''
for (const [k, n] of Object.entries(store.need)) if (!new RegExp(`^${k}=.+`, 'm').test(t)) t += `${t && !t.endsWith('\n') ? '\n' : ''}${k}=${randomBytes(n).toString('base64url')}\n`
writeFileSync(env, t, { mode: 0o600 })
const key = t.match(/^RECEIPT_KEY=(.+)$/m)[1].trim(), site = process.env.PUBLIC_URL || `http://localhost:${port}`
const storePort = process.env.STORE_PORT ?? '3300'
const e = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SITE_URL: site, SITE_URL: site, RECEIPT_URL: `http://127.0.0.1:${port}`, RECEIPT_KEY: key }
delete e.PORT
const next = dir + 'node_modules/next/dist/bin/next'
const dev = store.dev || process.env.DEV === '1'
if (!dev && process.env.SKIP_BUILD !== '1') execFileSync(process.execPath, [next, 'build'], { cwd: dir, env: e, stdio: 'inherit' })
const kids = [
  spawn(process.execPath, [next, dev ? 'dev' : 'start', '-p', storePort, '-H', '127.0.0.1'], { cwd: dir, env: e, stdio: 'inherit' }),
  spawn(process.execPath, ['live/server.ts'], { cwd: dir + '..', env: { ...process.env, PORT: port, RECEIPT_KEY: key, STORE_URL: `http://127.0.0.1:${storePort}`, MERCHANT: store.merchant, CURRENCY: store.currency, ...(store.data ? { DATA_DIR: store.data } : {}) }, stdio: 'inherit' }),
]
const stop = () => { kids.forEach(k => k.kill()); process.exit() }
kids.forEach(k => k.on('exit', stop)); process.on('SIGINT', stop); process.on('SIGTERM', stop)
