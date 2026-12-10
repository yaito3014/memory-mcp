import {
  OAuthError,
  OAuthErrorCode,
  type OAuthMetadata,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";

export type IssuerMetadata = OAuthMetadata & { jwks_uri: string };

/** The issuer's OpenID configuration, checked to be about that issuer. */
export async function fetchIssuerMetadata(
  issuer: string,
  fetchUrl: (url: string) => Promise<Response> = fetch,
): Promise<IssuerMetadata> {
  const url = new URL(".well-known/openid-configuration", issuer).href;
  const response = await fetchUrl(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const metadata = (await response.json()) as Partial<IssuerMetadata>;
  if (metadata.issuer !== issuer) {
    throw new Error(`${url} names issuer ${String(metadata.issuer)}`);
  }
  if (typeof metadata.jwks_uri !== "string") {
    throw new Error(`${url} has no jwks_uri`);
  }
  return metadata as IssuerMetadata;
}

export interface JwtVerifierOptions {
  /** The authorization server's issuer, compared exactly with `iss`. */
  issuer: string;
  /** This server's OAuth client id, which Authentik puts in `aud`. */
  audience: string;
  /** The only user (`sub`) whose tokens are accepted. */
  subject: string;
  /** The issuer's signing keys, usually its JWKS. */
  keys: JWTVerifyGetKey;
}

/** Accepts access tokens the issuer signed for this server and its owner. */
export function jwtVerifier({
  issuer,
  audience,
  subject,
  keys,
}: JwtVerifierOptions): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token) {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience,
        subject,
        requiredClaims: ["exp", "sub"],
      }).catch((e: unknown) => {
        // A JWKS fetch failure is the server's problem, not the token's.
        if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout))
          throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token");
        throw e;
      });
      // Authentik's ID tokens share the key, iss, aud, sub and exp of its access
      // tokens; only access tokens carry azp and scope.
      const { azp, scope } = payload;
      if (azp !== audience || typeof scope !== "string") {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "Not an access token",
        );
      }
      return {
        token,
        clientId: azp,
        scopes: scope.split(" ").filter(Boolean),
        expiresAt: payload.exp as number,
      };
    },
  };
}
