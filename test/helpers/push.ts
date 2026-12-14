// Helpers for the push tests: VAPID keys made with WebCrypto, so no key is ever
// written down in the repository.

import { fromBase64Url, toBase64Url } from "../../src/worker/push/base64url";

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

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: string, bits: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const infoBytes = new TextEncoder().encode(info);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: infoBytes }, key, bits));
}

/**
 * What a browser does with a push body (RFC 8291): decrypt it with the device's
 * own key and secret, and read the JSON. Written from the receiving side so
 * that the tests do not just check the sender against itself.
 */
export async function decryptPush(
  body: Uint8Array,
  device: { p256dh: string; auth: string; privateKey: CryptoKey },
): Promise<unknown> {
  const salt = body.slice(0, 16);
  const idLength = body[20] ?? 0;
  const asPublic = body.slice(21, 21 + idLength);
  const sealed = body.slice(21 + idLength);
  const uaPublic = fromBase64Url(device.p256dh);

  const senderKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const agreement = { name: "ECDH", public: senderKey, $public: senderKey };
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, device.privateKey, 256));
  const joined = new Uint8Array(14 + uaPublic.length + asPublic.length);
  joined.set(new TextEncoder().encode("WebPush: info\0"));
  joined.set(uaPublic, 14);
  joined.set(asPublic, 14 + uaPublic.length);
  const ikm = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: fromBase64Url(device.auth), info: joined },
    await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]),
    256,
  );
  const cek = await hkdf(new Uint8Array(ikm), salt, "Content-Encoding: aes128gcm\0", 128);
  const nonce = await hkdf(new Uint8Array(ikm), salt, "Content-Encoding: nonce\0", 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const record = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, sealed));
  const delimiter = record.lastIndexOf(2);
  return JSON.parse(new TextDecoder().decode(record.slice(0, delimiter)));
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
