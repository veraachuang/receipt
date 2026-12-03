// Real device auth via WebAuthn. The challenge is the SHA-256 of the cart, so the signature only fits that cart.
import { Approval, CartDoc, digest } from './store'
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const CRED = 'receipt-demo-passkey'

export async function deviceApprove(cart: CartDoc, signal: AbortSignal): Promise<Approval> {
  if (!window.PublicKeyCredential) throw new Error('This browser has no passkey support')
  if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) throw new Error('No Face ID / Touch ID found')
  const challenge = await digest(cart)
  let saved = JSON.parse(localStorage.getItem(CRED) || 'null') as { id: string; publicKey: string; alg: number } | null
  if (!saved) {
    const c = await navigator.credentials.create({ signal, publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Receipt demo' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'alex.m@demo', displayName: 'Alex M. (Receipt demo)' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000,
    } }) as PublicKeyCredential
    const r = c.response as AuthenticatorAttestationResponse
    saved = { id: b64(c.rawId), publicKey: b64(r.getPublicKey()!), alg: r.getPublicKeyAlgorithm() }
    localStorage.setItem(CRED, JSON.stringify(saved))
  }
  const a = await navigator.credentials.get({ signal, publicKey: {
    challenge, userVerification: 'required', timeout: 60000, allowCredentials: [{ type: 'public-key', id: un64(saved.id), transports: ['internal'] }],
  } }) as PublicKeyCredential
  const r = a.response as AuthenticatorAssertionResponse
  const ap: Approval = {
    method: 'Device passkey (Face ID / Touch ID)', simulated: false, at: Date.now(), credentialId: saved.id, signature: b64(r.signature),
    authenticatorData: b64(r.authenticatorData), clientDataJSON: b64(r.clientDataJSON), publicKey: saved.publicKey, alg: saved.alg, verified: false,
  }
  ap.verified = await verifyApproval(ap, cart)
  if (!ap.verified) throw new Error('The device signature could not be verified')
  return ap
}

function derToRaw(d: Uint8Array) {
  const out = new Uint8Array(64); let p = 2
  for (let i = 0; i < 2; i++) {
    const len = d[p + 1]; let v = d.slice(p + 2, p + 2 + len); p += 2 + len
    while (v.length > 32) v = v.slice(1)
    out.set(v, 32 * i + 32 - v.length)
  }
  return out
}
/** Checks the signature with the passkey's public key AND that the signed challenge is this cart's hash. */
export async function verifyApproval(a: Approval, cart: CartDoc): Promise<boolean> {
  if (a.simulated || !a.signature) return false
  const client = un64(a.clientDataJSON!), authData = un64(a.authenticatorData!)
  if (JSON.parse(new TextDecoder().decode(client)).challenge !== b64(await digest(cart))) return false
  if (!(authData[32] & 4)) return false // user-verified flag
  const ch = new Uint8Array(await crypto.subtle.digest('SHA-256', client))
  const msg = new Uint8Array([...authData, ...ch])
  const ec = a.alg === -7
  const key = await crypto.subtle.importKey('spki', un64(a.publicKey!), ec ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const sig = un64(a.signature)
  return crypto.subtle.verify(ec ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', key, ec ? derToRaw(sig) : sig, msg)
}
