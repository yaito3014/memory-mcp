import { OAuthError } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { staticTokenVerifier } from "./index.ts";

const secret = "a".repeat(32) + "-fixed-token";

describe("staticTokenVerifier", () => {
  it("accepts the configured token, with an expiry an hour out", async () => {
    const verifier = staticTokenVerifier(secret, () => 1_000_000);
    expect(await verifier.verifyAccessToken(secret)).toEqual({
      token: secret,
      clientId: "static-token",
      scopes: [],
      expiresAt: 1_000_000 + 3600,
    });
  });

  it.each(["", "wrong", secret.slice(0, -1), `${secret}x`])(
    "refuses %j as an invalid token",
    async (token) => {
      const error = await staticTokenVerifier(secret)
        .verifyAccessToken(token)
        .then(
          () => undefined,
          (e: unknown) => e,
        );
      expect(error).toBeInstanceOf(OAuthError);
      expect((error as OAuthError).code).toBe("invalid_token");
    },
  );

  it("refuses to start with a short secret", () => {
    expect(() => staticTokenVerifier("too-short")).toThrow(/at least 32/);
  });
});
