// Web Push building blocks: the content encryption against the worked example
// of RFC 8291 section 5, and the structure and claims of the VAPID token.

import { describe, expect, it } from "vitest";
import { fromBase64Url, toBase64Url } from "../../src/worker/push/base64url";
import { MAX_PLAINTEXT_BYTES, encryptPayload } from "../../src/worker/push/encrypt";
import { VAPID_SUBJECT, vapidAuthorization, vapidToken } from "../../src/worker/push/vapid";
import { makeVapidKeys } from "../helpers/push";

// RFC 8291 section 5 (and appendix A): the example message and its keys.
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

async function rfcEphemeral(): Promise<CryptoKeyPair> {
  const point = fromBase64Url(RFC.asPublic);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: RFC.asPrivate,
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33)),
      ext: true,
    },
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveBits"],
  );
  const publicKey = await crypto.subtle.importKey("raw", point, { name: "ECDH", namedCurve: "P-256" }, true, []);
  return { privateKey, publicKey };
}

describe("push encryption (RFC 8291)", () => {
  it("produces the body of the RFC's worked example", async () => {
    const body = await encryptPayload(
      new TextEncoder().encode(RFC.plaintext),
      fromBase64Url(RFC.uaPublic),
      fromBase64Url(RFC.authSecret),
      { ephemeral: await rfcEphemeral(), salt: fromBase64Url(RFC.salt) },
    );
    expect(toBase64Url(body)).toBe(RFC.body);
  });

  it("writes the RFC 8188 header: salt, record size 4096, the sender's 65-byte key", async () => {
    const body = await encryptPayload(new TextEncoder().encode("hello"), fromBase64Url(RFC.uaPublic), fromBase64Url(RFC.authSecret));
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(body[21]).toBe(4);
    // header (16 + 4 + 1 + 65) + message + padding delimiter + 16-byte tag
    expect(body.length).toBe(86 + 5 + 1 + 16);
  });

  it("uses a fresh salt and sender key for every message", async () => {
    const send = () => encryptPayload(new TextEncoder().encode("same"), fromBase64Url(RFC.uaPublic), fromBase64Url(RFC.authSecret));
    expect(toBase64Url(await send())).not.toBe(toBase64Url(await send()));
  });

  it("refuses a message that does not fit one record and a key that is not a P-256 point", async () => {
    const uaPublic = fromBase64Url(RFC.uaPublic);
    const auth = fromBase64Url(RFC.authSecret);
    await expect(encryptPayload(new Uint8Array(MAX_PLAINTEXT_BYTES + 1), uaPublic, auth)).rejects.toThrow();
    await expect(encryptPayload(new Uint8Array(MAX_PLAINTEXT_BYTES), uaPublic, auth)).resolves.toBeInstanceOf(Uint8Array);
    await expect(encryptPayload(new Uint8Array(5), uaPublic.slice(1), auth)).rejects.toThrow();
  });
});

function decodePart(part: string | undefined): unknown {
  return JSON.parse(new TextDecoder().decode(fromBase64Url(part ?? "")));
}

describe("VAPID token (RFC 8292)", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  const endpoint = "https://fcm.googleapis.com/fcm/send/example-device";

  it("is an ES256 JWT with the push service as audience, an expiry within 24 hours and a subject", async () => {
    const keys = await makeVapidKeys();
    const token = await vapidToken(endpoint, keys.privateKey, keys.publicKey, now);
    const [header, claims, signature, extra] = token.split(".");
    expect(extra).toBeUndefined();
    expect(decodePart(header)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(decodePart(claims)).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
      sub: VAPID_SUBJECT,
    });
    expect(VAPID_SUBJECT.startsWith("https://")).toBe(true);
    expect(fromBase64Url(signature ?? "")).toHaveLength(64);
  });

  it("carries a signature that the public key verifies, and only for that exact text", async () => {
    const keys = await makeVapidKeys();
    const token = await vapidToken(endpoint, keys.privateKey, keys.publicKey, now);
    const [header, claims, signature] = token.split(".");
    const verify = (text: string) =>
      crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        keys.verifyKey,
        fromBase64Url(signature ?? ""),
        new TextEncoder().encode(text),
      );
    expect(await verify(`${header}.${claims}`)).toBe(true);
    expect(await verify(`${header}.${claims}x`)).toBe(false);
  });

  it("builds the Authorization value with the token and the public key", async () => {
    const keys = await makeVapidKeys();
    const value = await vapidAuthorization(endpoint, keys.privateKey, keys.publicKey, now);
    expect(value).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    expect(value.endsWith(`k=${keys.publicKey}`)).toBe(true);
  });

  it("refuses a public key that is not an uncompressed P-256 point", async () => {
    const keys = await makeVapidKeys();
    await expect(vapidToken(endpoint, keys.privateKey, "AAAA", now)).rejects.toThrow();
  });
});
