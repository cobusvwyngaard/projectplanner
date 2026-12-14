// VAPID (RFC 8292): the signed token that tells a push service which server is
// sending. The private key is the 32-byte P-256 scalar and the public key the
// 65-byte uncompressed point, both as base64url (SETUP.md has the command that
// makes them).

import { fromBase64Url, toBase64Url } from "./base64url";

/**
 * The `sub` claim: a way for a push service to reach the sender. The planner
 * keeps no contact address in code, so this names the Workers address it runs
 * under, which is all a push service needs.
 */
export const VAPID_SUBJECT = "https://projectplanner.workers.dev";

/** A token is valid for 12 hours; services accept up to 24. */
const TOKEN_LIFETIME_S = 12 * 60 * 60;

const text = new TextEncoder();

function encodeJson(value: Readonly<Record<string, string | number>>): string {
  return toBase64Url(text.encode(JSON.stringify(value)));
}

async function importSigningKey(privateKey: string, publicKey: string): Promise<CryptoKey> {
  const point = fromBase64Url(publicKey);
  if (point.length !== 65 || point[0] !== 4) throw new Error("The VAPID public key is not a P-256 point.");
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    d: privateKey,
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33)),
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** The signed token for one push service (the origin of `endpoint`). */
export async function vapidToken(endpoint: string, privateKey: string, publicKey: string, now: Date): Promise<string> {
  const header = encodeJson({ typ: "JWT", alg: "ES256" });
  const claims = encodeJson({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + TOKEN_LIFETIME_S,
    sub: VAPID_SUBJECT,
  });
  const signingInput = `${header}.${claims}`;
  const key = await importSigningKey(privateKey, publicKey);
  // WebCrypto signs ECDSA as the raw r||s pair, which is the form a JWS wants.
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text.encode(signingInput)));
  return `${signingInput}.${toBase64Url(signature)}`;
}

/** The Authorization header value of RFC 8292 section 3. */
export async function vapidAuthorization(endpoint: string, privateKey: string, publicKey: string, now: Date): Promise<string> {
  return `vapid t=${await vapidToken(endpoint, privateKey, publicKey, now)}, k=${publicKey}`;
}
