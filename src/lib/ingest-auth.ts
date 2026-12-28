import crypto from "crypto";
import type { NextRequest } from "next/server";

export function verifyIngestSecret(req: NextRequest): boolean {
  const expected = process.env.INGEST_SECRET?.trim();
  if (!expected) return false;

  const provided =
    req.headers.get("x-ingest-secret")?.trim() ||
    req.headers
      .get("authorization")
      ?.replace(/^Bearer\s+/i, "")
      .trim();

  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, "utf-8");
  const providedBuf = Buffer.from(provided, "utf-8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
