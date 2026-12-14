// Content encryption for Web Push: aes128gcm (RFC 8188) with the key
// agreement of RFC 8291, written with the Workers' WebCrypto only. One record
// holds the whole message, so the payload must stay small (a notification).

import { concatBytes } from "./base64url";

const RECORD_SIZE = 4096;
const TAG_BYTES = 16;
const PUBLIC_KEY_BYTES = 65;
/** The largest message that fits one record: the record, less the padding delimiter and the tag. */
export const MAX_PLAINTEXT_BYTES = RECORD_SIZE - 1 - TAG_BYTES;

const text = new TextEncoder();
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

export interface EncryptOptions {
  /** The sender's one-off key pair; made fresh for every message unless a test fixes it. */
  ephemeral?: CryptoKeyPair;
  /** 16 random bytes; made fresh for every message unless a test fixes it. */
  salt?: Uint8Array;
}

async function newEphemeralPair(): Promise<CryptoKeyPair> {
  const pair = await crypto.subtle.generateKey(P256, true, ["deriveBits"]);
  if (!("privateKey" in pair)) throw new Error("No key pair was made.");
  return pair;
}

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, bits: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bits));
}

/**
 * Encrypt `plaintext` for one subscription: `uaPublic` is its 65-byte P-256
 * public key (p256dh) and `authSecret` its 16-byte auth secret. Returns the
 * request body: the RFC 8188 header (salt, record size, sender key) followed by
 * the single encrypted record.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  uaPublic: Uint8Array,
  authSecret: Uint8Array,
  options: EncryptOptions = {},
): Promise<Uint8Array> {
  if (plaintext.length > MAX_PLAINTEXT_BYTES) throw new Error("The message is too large for one record.");
  if (uaPublic.length !== PUBLIC_KEY_BYTES || uaPublic[0] !== 4) throw new Error("The subscription key is not a P-256 point.");

  const ephemeral = options.ephemeral ?? (await newEphemeralPair());
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const exported = await crypto.subtle.exportKey("raw", ephemeral.publicKey);
  if (!(exported instanceof ArrayBuffer)) throw new Error("The public key was not exported as bytes.");
  const asPublic = new Uint8Array(exported);

  const uaKey = await crypto.subtle.importKey("raw", uaPublic, P256, false, []);
  // The runtime reads the peer key from `public`, as the Web Crypto standard says; the generated
  // Workers types call that member `$public`, so both are given.
  const agreement = { name: "ECDH", public: uaKey, $public: uaKey };
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, ephemeral.privateKey, 256));

  // RFC 8291 section 3.4: the input keying material mixes in both public keys and the auth secret.
  const keyInfo = concatBytes(text.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(shared, authSecret, keyInfo, 256);
  // RFC 8188 section 2.2 and 2.3: the content encryption key and the nonce.
  const cek = await hkdf(ikm, salt, text.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(ikm, salt, text.encode("Content-Encoding: nonce\0"), 96);

  // 0x02 marks the last (here the only) record.
  const record = concatBytes(plaintext, Uint8Array.of(2));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record));

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, RECORD_SIZE);
  return concatBytes(salt, recordSize, Uint8Array.of(asPublic.length), asPublic, sealed);
}
