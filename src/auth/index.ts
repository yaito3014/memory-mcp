import { createHash, timingSafeEqual } from "node:crypto";
import {
  OAuthError,
  OAuthErrorCode,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";

const MIN_SECRET_LENGTH = 32;
// The bearer gate refuses tokens without an expiry; a fixed token gets a rolling one.
const EXPIRES_IN_SECONDS = 3600;

const digest = (value: string): Buffer =>
  createHash("sha256").update(value).digest();

/** Accepts exactly one pre-shared bearer token. */
export function staticTokenVerifier(
  secret: string,
  now: () => number = () => Math.floor(Date.now() / 1000),
): OAuthTokenVerifier {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `The token must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
  const expected = digest(secret);
  return {
    async verifyAccessToken(token) {
      // Comparing digests keeps the comparison constant-time regardless of length.
      if (!timingSafeEqual(digest(token), expected)) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token");
      }
      return {
        token,
        clientId: "static-token",
        scopes: [],
        expiresAt: now() + EXPIRES_IN_SECONDS,
      };
    },
  };
}
