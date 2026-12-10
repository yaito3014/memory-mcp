import { serve } from "@hono/node-server";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createRemoteJWKSet } from "jose";
import { fetchIssuerMetadata, jwtVerifier } from "#auth";
import { createApp } from "#http";
import { openStore } from "#store";
import { registerTools } from "#tools";
import pkg from "../package.json" with { type: "json" };

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} must be set`);
    process.exit(2);
  }
  return value;
}

const usage = "usage: node src/main.ts stdio|http";
const mode = process.argv[2];
if (mode !== "stdio" && mode !== "http") {
  console.error(usage);
  process.exit(2);
}

const store = openStore(required("MEMORY_ROOT"));
const newServer = (): McpServer => {
  const server = new McpServer({ name: "memory-mcp", version: pkg.version });
  registerTools(server, store);
  return server;
};

if (mode === "stdio") {
  await newServer().connect(new StdioServerTransport());
} else {
  const issuer = required("MEMORY_OAUTH_ISSUER");
  // Fetched once at startup, so a wrong issuer stops the server instead of
  // failing every request.
  const metadata = await fetchIssuerMetadata(issuer);
  const app = createApp({
    mcp: createMcpHandler(newServer),
    verifier: jwtVerifier({
      issuer,
      audience: required("MEMORY_OAUTH_CLIENT_ID"),
      subject: required("MEMORY_OAUTH_SUBJECT"),
      keys: createRemoteJWKSet(new URL(metadata.jwks_uri)),
    }),
    auth: {
      resourceServerUrl: new URL(required("MEMORY_URL")),
      oauthMetadata: metadata,
      scopesSupported: ["openid"],
      resourceName: "Agent memory",
    },
  });
  const port = Number(process.env.PORT ?? 8080);
  serve({ fetch: app.fetch, port }, () =>
    console.log(`memory-mcp ${pkg.version} listening on :${port}`),
  );
}
