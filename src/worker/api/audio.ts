// What captures and feedback share about audio uploads: the size and type
// limits, and streaming a stored object with Range support.

import type { Context } from "hono";
import type { AppBindings } from "../env";
import { NotFoundError } from "../lib/errors";

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_TEXT = 20000;

export function isAllowedMime(mime: string): boolean {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base.startsWith("audio/")) return true;
  return base === "video/webm" || base === "video/mp4";
}

/** Stream (or answer HEAD for) the R2 object at `key`, honouring a Range header. */
export async function streamStoredAudio(
  c: Context<AppBindings>,
  headOnly: boolean,
  key: string,
  storedMime: string | null,
  missing: string,
): Promise<Response> {
  const headObj = await c.env.AUDIO.head(key);
  if (!headObj) throw new NotFoundError(missing);
  const size = headObj.size;
  const mime = storedMime ?? headObj.httpMetadata?.contentType ?? "application/octet-stream";
  const etag = headObj.httpEtag ?? '"' + headObj.etag + '"';

  const headers = new Headers();
  headers.set("Content-Type", mime);
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", etag);
  headers.set("Content-Disposition", "inline");
  headers.set("Cache-Control", "private, max-age=3600");

  async function fullFile(): Promise<Response> {
    const obj = await c.env.AUDIO.get(key);
    if (!obj) throw new NotFoundError(missing);
    const h = new Headers(headers);
    h.set("Content-Length", String(size));
    return new Response(obj.body, { status: 200, headers: h });
  }

  if (headOnly) {
    headers.set("Content-Length", String(size));
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = c.req.header("range");
  if (!rangeHeader) return fullFile();

  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bytes=")) return fullFile();
  const spec = trimmed.slice(6).trim();
  if (spec.includes(",")) return fullFile();
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m) return fullFile();
  const aStr = m[1] ?? "";
  const bStr = m[2] ?? "";
  if (aStr === "" && bStr === "") return fullFile();

  let start: number;
  let end: number;
  if (aStr === "") {
    const n = Number(bStr);
    if (!Number.isFinite(n) || n <= 0) {
      headers.set("Content-Range", "bytes */" + size);
      return new Response(null, { status: 416, headers });
    }
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(aStr);
    end = bStr === "" ? size - 1 : Number(bStr);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return fullFile();
    if (start < 0 || start >= size) {
      headers.set("Content-Range", "bytes */" + size);
      return new Response(null, { status: 416, headers });
    }
    if (end >= size) end = size - 1;
    if (start > end) {
      headers.set("Content-Range", "bytes */" + size);
      return new Response(null, { status: 416, headers });
    }
  }
  if (start < 0 || start >= size) {
    headers.set("Content-Range", "bytes */" + size);
    return new Response(null, { status: 416, headers });
  }
  if (end >= size) end = size - 1;
  if (start > end) {
    headers.set("Content-Range", "bytes */" + size);
    return new Response(null, { status: 416, headers });
  }

  const length = end - start + 1;
  const obj = await c.env.AUDIO.get(key, { range: { offset: start, length } });
  if (!obj) throw new NotFoundError(missing);
  const h = new Headers(headers);
  h.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  h.set("Content-Length", String(length));
  return new Response(obj.body, { status: 206, headers: h });
}
