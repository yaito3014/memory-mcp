import { OAuthError } from "@modelcontextprotocol/server";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWTPayload,
} from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { fetchIssuerMetadata, jwtVerifier } from "./index.ts";

const issuer = "https://id.example.com/application/o/mem/";
const audience = "mem-client-id";
const subject = "owner-sub";

let key: CryptoKey;
let otherKey: CryptoKey;
let verifier: ReturnType<typeof jwtVerifier>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  key = pair.privateKey;
  otherKey = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  verifier = jwtVerifier({
    issuer,
    audience,
    subject,
    keys: createLocalJWKSet({ keys: [jwk] }),
  });
});

function sign(
  claims: JWTPayload,
  { signingKey = key, expiresIn = "1h" } = {},
): Promise<string> {
  return new SignJWT({
    azp: audience,
    scope: "openid offline_access",
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(claims.iss ?? issuer)
    .setAudience(claims.aud ?? audience)
    .setSubject(claims.sub ?? subject)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(signingKey);
}

async function refusal(token: string): Promise<unknown> {
  return verifier.verifyAccessToken(token).then(
    () => undefined,
    (e: unknown) => e,
  );
}

function expectInvalidToken(error: unknown): void {
  expect(error).toBeInstanceOf(OAuthError);
  expect((error as OAuthError).code).toBe("invalid_token");
}

describe("jwtVerifier", () => {
  it("accepts the owner's token for this client and reports its claims", async () => {
    const token = await sign({});
    const info = await verifier.verifyAccessToken(token);
    expect(info.token).toBe(token);
    expect(info.clientId).toBe(audience);
    expect(info.scopes).toEqual(["openid", "offline_access"]);
    expect(info.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  it.each<[string, JWTPayload]>([
    ["another issuer", { iss: "https://id.example.com/application/o/lore/" }],
    ["another audience", { aud: "lore-client-id" }],
    ["another user", { sub: "someone-else" }],
    ["another client's session", { azp: "lore-client-id" }],
  ])("refuses a token from %s", async (_, claims) => {
    expectInvalidToken(await refusal(await sign(claims)));
  });

  it("refuses the owner's ID token, which only access tokens' azp and scope tell apart", async () => {
    const idToken = await sign({ azp: undefined, scope: undefined });
    expectInvalidToken(await refusal(idToken));
  });

  it("refuses an expired token", async () => {
    expectInvalidToken(await refusal(await sign({}, { expiresIn: "-1m" })));
  });

  it("refuses a token signed by another key", async () => {
    expectInvalidToken(await refusal(await sign({}, { signingKey: otherKey })));
  });

  it("refuses an unsigned token", async () => {
    const [, payload] = (await sign({})).split(".");
    const header = Buffer.from('{"alg":"none"}').toString("base64url");
    expectInvalidToken(await refusal(`${header}.${payload}.`));
  });

  it("refuses something that is not a JWT", async () => {
    expectInvalidToken(await refusal("not-a-jwt"));
  });
});

describe("fetchIssuerMetadata", () => {
  const metadata = {
    issuer,
    authorization_endpoint: "https://id.example.com/application/o/authorize/",
    token_endpoint: "https://id.example.com/application/o/token/",
    jwks_uri: `${issuer}jwks/`,
    response_types_supported: ["code"],
  };

  function serving(body: unknown, status = 200) {
    const urls: string[] = [];
    const fetch = async (url: string | URL | Request) => {
      urls.push(String(url));
      return Response.json(body, { status });
    };
    return { urls, fetch };
  }

  it("reads the issuer's OpenID configuration", async () => {
    const { urls, fetch } = serving(metadata);
    expect(await fetchIssuerMetadata(issuer, fetch)).toEqual(metadata);
    expect(urls).toEqual([`${issuer}.well-known/openid-configuration`]);
  });

  it("refuses metadata naming another issuer", async () => {
    const { fetch } = serving({ ...metadata, issuer: "https://evil.example/" });
    await expect(fetchIssuerMetadata(issuer, fetch)).rejects.toThrow(
      /names issuer https:\/\/evil.example\//,
    );
  });

  it("refuses metadata without a JWKS", async () => {
    const { fetch } = serving({ ...metadata, jwks_uri: undefined });
    await expect(fetchIssuerMetadata(issuer, fetch)).rejects.toThrow(
      /jwks_uri/,
    );
  });

  it("reports an HTTP failure", async () => {
    const { fetch } = serving({}, 503);
    await expect(fetchIssuerMetadata(issuer, fetch)).rejects.toThrow(/503/);
  });
});
