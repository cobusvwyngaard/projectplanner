// Helpers for the push tests: VAPID keys made with WebCrypto, so no key is ever
// written down in the repository.

import { toBase64Url } from "../../src/worker/push/base64url";

export interface TestVapidKeys {
  privateKey: string;
  publicKey: string;
  verifyKey: CryptoKey;
}

async function exportBytes(key: CryptoKey): Promise<Uint8Array> {
  const raw = await crypto.subtle.exportKey("raw", key);
  if (!(raw instanceof ArrayBuffer)) throw new Error("The key was not exported as bytes.");
  return new Uint8Array(raw);
}

/** A fresh VAPID key pair in the form the Worker's variables hold it. */
export async function makeVapidKeys(): Promise<TestVapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  if (!("privateKey" in pair)) throw new Error("No key pair was made.");
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (jwk instanceof ArrayBuffer || !jwk.d) throw new Error("The private key was not exported.");
  return { privateKey: jwk.d, publicKey: toBase64Url(await exportBytes(pair.publicKey)), verifyKey: pair.publicKey };
}

/** A subscription as a browser would make it: a P-256 key pair for the device and an auth secret. */
export async function makeSubscription(endpoint: string): Promise<{
  endpoint: string;
  p256dh: string;
  auth: string;
  privateKey: CryptoKey;
}> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  if (!("privateKey" in pair)) throw new Error("No key pair was made.");
  return {
    endpoint,
    p256dh: toBase64Url(await exportBytes(pair.publicKey)),
    auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    privateKey: pair.privateKey,
  };
}
