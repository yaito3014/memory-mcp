import {
  getOAuthProtectedResourceMetadataUrl,
  oauthMetadataResponse,
  requireBearerAuth,
  type AuthInfo,
  type AuthMetadataOptions,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { Hono } from "hono";

/** The MCP endpoint, served one web-standard request at a time. */
export interface McpFetchHandler {
  fetch(request: Request, options?: { authInfo?: AuthInfo }): Promise<Response>;
}

export interface AppDeps {
  mcp: McpFetchHandler;
  verifier: OAuthTokenVerifier;
  /** This server's public URL and the authorization server clients go to. */
  auth: AuthMetadataOptions;
}

export function createApp({ mcp, verifier, auth }: AppDeps): Hono {
  const gate = requireBearerAuth({
    verifier,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(
      auth.resourceServerUrl,
    ),
  });
  const app = new Hono();

  app.get("/healthz", (c) => c.text("ok"));

  app.get(
    "/.well-known/*",
    (c) => oauthMetadataResponse(c.req.raw, auth) ?? c.notFound(),
  );

  app.all("/mcp", async (c) => {
    const result = await gate(c.req.raw);
    if (result instanceof Response) return result;
    return mcp.fetch(c.req.raw, { authInfo: result });
  });

  return app;
}
