import { readFile } from "node:fs/promises";
import { serve } from "@hono/node-server";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createRemoteJWKSet } from "jose";
import { fetchIssuerMetadata, jwtVerifier } from "#auth";
import { createApp } from "#http";
import { githubProposals } from "#proposals";
import { openStore } from "#store";
import { registerTools, type MemoryProposer } from "#tools";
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

/** Proposals are on when the GitHub App is configured, all of it or none. */
async function proposer(): Promise<MemoryProposer | undefined> {
  const settings = [
    "MEMORY_GITHUB_APP_CLIENT_ID",
    "MEMORY_GITHUB_APP_KEY_FILE",
    "MEMORY_GITHUB_REPOSITORY",
  ];
  if (settings.every((name) => !process.env[name])) return undefined;
  const repository = required("MEMORY_GITHUB_REPOSITORY");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    console.error("MEMORY_GITHUB_REPOSITORY must be owner/name");
    process.exit(2);
  }
  return githubProposals({
    clientId: required("MEMORY_GITHUB_APP_CLIENT_ID"),
    privateKey: await readFile(required("MEMORY_GITHUB_APP_KEY_FILE"), "utf8"),
    repository,
  });
}

const store = openStore(required("MEMORY_ROOT"));
const serverFactory = (proposals?: MemoryProposer) => (): McpServer => {
  const server = new McpServer({ name: "memory-mcp", version: pkg.version });
  registerTools(server, store, proposals);
  return server;
};

if (mode === "stdio") {
  await serverFactory()().connect(new StdioServerTransport());
} else {
  const newServer = serverFactory(await proposer());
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
