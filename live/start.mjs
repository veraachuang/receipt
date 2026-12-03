// Starts the Thessel storefront (private, port 3300) and Receipt in front of it (port 8787).
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
const dir = new URL('../thessel/', import.meta.url).pathname, env = dir + '.env', port = process.env.PORT ?? '8787'
let t = existsSync(env) ? readFileSync(env, 'utf8') : ''
const need = { BACKOFFICE_PASSWORD: 16, SANDBOX_SECRET: 32, RECEIPT_KEY: 32 }
for (const [k, n] of Object.entries(need)) if (!new RegExp(`^${k}=.+`, 'm').test(t)) t += `${t && !t.endsWith('\n') ? '\n' : ''}${k}=${randomBytes(n).toString('base64url')}\n`
writeFileSync(env, t, { mode: 0o600 })
const key = t.match(/^RECEIPT_KEY=(.+)$/m)[1].trim(), site = process.env.PUBLIC_URL || `http://localhost:${port}`
const storePort = process.env.STORE_PORT ?? '3300'
const e = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SITE_URL: site, RECEIPT_URL: `http://127.0.0.1:${port}`, RECEIPT_KEY: key }
delete e.PORT
const next = dir + 'node_modules/next/dist/bin/next'
if (process.env.SKIP_BUILD !== '1') execFileSync(process.execPath, [next, 'build'], { cwd: dir, env: e, stdio: 'inherit' })
const kids = [
  spawn(process.execPath, [next, 'start', '-p', storePort, '-H', '127.0.0.1'], { cwd: dir, env: e, stdio: 'inherit' }),
  spawn(process.execPath, ['live/server.ts'], { cwd: dir + '..', env: { ...process.env, PORT: port, RECEIPT_KEY: key, STORE_URL: `http://127.0.0.1:${storePort}` }, stdio: 'inherit' }),
]
const stop = () => { kids.forEach(k => k.kill()); process.exit() }
kids.forEach(k => k.on('exit', stop)); process.on('SIGINT', stop); process.on('SIGTERM', stop)
