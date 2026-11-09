import {
  createCipheriv, createDecipheriv, createHash, createHmac, createPublicKey, createVerify, hkdfSync, randomBytes, scrypt, timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../../config.js';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Same format as hashPassword in auth.ts, which does not export its verifier. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

export const TOTP_PERIOD = 30;

/** RFC 6238 / RFC 4226 with SHA-1 by default, which is what authenticator apps implement. */
export function totp(secret: Buffer, step: number, digits = 6, algorithm: 'sha1' | 'sha256' | 'sha512' = 'sha1'): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac(algorithm, secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(code).padStart(digits, '0');
}

export const totpStep = (now = Date.now()) => Math.floor(now / 1000 / TOTP_PERIOD);

/**
 * Accepts one step of clock drift either way. Returns the matched step, and refuses any step at or
 * before lastStep, so a code cannot be used twice.
 */
export function verifyTotp(secret: Buffer, code: string, lastStep: number, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(now);
  for (const step of [current - 1, current, current + 1]) {
    if (step > lastStep && safeEqual(totp(secret, step), code)) return step;
  }
  return null;
}

export function otpauthUri(issuer: string, account: string, secret: string) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD}`;
}

export function recoveryCode() {
  const raw = base32Encode(randomBytes(10));
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}
export const normaliseRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, '');

function derive(purpose: string) {
  return Buffer.from(hkdfSync('sha256', config.jwtSecret, 'financeai-platform', purpose, 32));
}

/** A short, non-secret name for a key, stored with each value so the right key is chosen to open it. */
export const keyId = (key: Buffer) => createHash('sha256').update(key).digest('hex').slice(0, 8);

/**
 * AES-256-GCM under DATA_ENCRYPTION_KEY, written as `v2.<key id>.<iv>.<tag>.<body>`.
 *
 * Values from before that key existed have three parts and were sealed under a key derived from JWT_SECRET. They still
 * open, and outside production a missing DATA_ENCRYPTION_KEY keeps sealing that way so a development setup needs no
 * new secret. `npm run keys:rotate` moves every stored value onto the current key.
 */
export function seal(plain: string): string {
  const key = config.dataKeys.current;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key ?? derive('seal'), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const sealed = `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${body.toString('base64')}`;
  return key ? `v2.${keyId(key)}.${sealed}` : sealed;
}

export function unseal(sealed: string): string {
  const parts = sealed.split('.');
  let key: Buffer;
  if (parts[0] === 'v2') {
    const { current, previous } = config.dataKeys;
    const found = [current, ...previous].find((k): k is Buffer => k !== null && keyId(k) === parts[1]);
    if (!found) throw new Error(`No configured data key has id ${parts[1]}; add it to DATA_ENCRYPTION_KEYS_PREVIOUS`);
    key = found;
    parts.splice(0, 2);
  } else {
    key = derive('seal');
  }
  const [iv, tag, body] = parts.map((p) => Buffer.from(p, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

/** True when a stored value is already sealed under the current key, so rotation can skip it. */
export function sealedWithCurrentKey(sealed: string): boolean {
  const key = config.dataKeys.current;
  return key !== null && sealed.startsWith(`v2.${keyId(key)}.`);
}

/** Every column holding sealed values, for rotation. */
export const SEALED_COLUMNS = [
  { table: 'user_mfa', key: 'user_id', column: 'secret_enc' },
  { table: 'platform_operators', key: 'id', column: 'totp_secret_enc' },
  { table: 'oidc_providers', key: 'id', column: 'client_secret_enc' },
  { table: 'connections', key: 'id', column: 'credentials_enc' },
] as const;

export const operatorKey = () => derive('operator-session').toString('hex');

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

export interface IdTokenCheck { issuer: string; audience: string; nonce: string; jwks: { keys: any[] }; now?: number }

/** Verifies an RS256 OIDC ID token. Any other algorithm is refused, which rules out alg=none and HS256 key confusion. */
export function verifyIdToken(token: string, check: IdTokenCheck): Record<string, any> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('Unsupported ID token algorithm');
  const jwk = check.jwks.keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) throw new Error('Unknown ID token key');
  const verifier = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`);
  if (!verifier.verify(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) {
    throw new Error('Bad ID token signature');
  }
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  const now = check.now ?? Math.floor(Date.now() / 1000);
  if (claims.iss !== check.issuer) throw new Error('ID token issuer mismatch');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(check.audience)) throw new Error('ID token audience mismatch');
  if (audiences.length > 1 && claims.azp !== check.audience) throw new Error('ID token authorised party mismatch');
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new Error('ID token expired');
  if (typeof claims.iat !== 'number' || claims.iat > now + 60) throw new Error('ID token issued in the future');
  if (typeof claims.nonce !== 'string' || !safeEqual(claims.nonce, check.nonce)) throw new Error('ID token nonce mismatch');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('ID token has no subject');
  return claims;
}
