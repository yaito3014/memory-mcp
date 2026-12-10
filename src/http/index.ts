import {
  requireBearerAuth,
  type AuthInfo,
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
}

export function createApp({ mcp, verifier }: AppDeps): Hono {
  const gate = requireBearerAuth({ verifier });
  const app = new Hono();

  app.get("/healthz", (c) => c.text("ok"));

  app.all("/mcp", async (c) => {
    const auth = await gate(c.req.raw);
    if (auth instanceof Response) return auth;
    return mcp.fetch(c.req.raw, { authInfo: auth });
  });

  return app;
}
