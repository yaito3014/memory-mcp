import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type AuthMetadataOptions,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { registerTools, type MemoryReader } from "#tools";
import { createApp, type McpFetchHandler } from "./index.ts";

const verifier: OAuthTokenVerifier = {
  async verifyAccessToken(token) {
    if (token !== "good") {
      throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token");
    }
    return { token, clientId: "test", scopes: [], expiresAt: 4_000_000_000 };
  },
};

const issuer = "https://id.example.com/application/o/mem/";
const auth: AuthMetadataOptions = {
  resourceServerUrl: new URL("https://memory.test/mcp"),
  oauthMetadata: {
    issuer,
    authorization_endpoint: "https://id.example.com/application/o/authorize/",
    token_endpoint: "https://id.example.com/application/o/token/",
    response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"],
  },
};
const metadataUrl =
  "https://memory.test/.well-known/oauth-protected-resource/mcp";

function recordingHandler(): McpFetchHandler & { seen: AuthInfo[] } {
  const seen: AuthInfo[] = [];
  return {
    seen,
    async fetch(_request, options) {
      if (options?.authInfo) seen.push(options.authInfo);
      return new Response("from mcp", { status: 200 });
    },
  };
}

describe("routes", () => {
  it("answers /healthz without a token", async () => {
    const app = createApp({ mcp: recordingHandler(), verifier, auth });
    const response = await app.request("/healthz");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  it("refuses /mcp without a token, with a Bearer challenge", async () => {
    const mcp = recordingHandler();
    const app = createApp({ mcp, verifier, auth });
    const response = await app.request("/mcp", { method: "POST" });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toMatch(/^Bearer /);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${metadataUrl}"`,
    );
    expect(mcp.seen).toEqual([]);
  });

  it("refuses /mcp with a wrong token", async () => {
    const mcp = recordingHandler();
    const app = createApp({ mcp, verifier, auth });
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { Authorization: "Bearer bad" },
    });
    expect(response.status).toBe(401);
    expect(mcp.seen).toEqual([]);
  });

  it("passes an authorized /mcp request to the handler with its auth info", async () => {
    const mcp = recordingHandler();
    const app = createApp({ mcp, verifier, auth });
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { Authorization: "Bearer good" },
    });
    expect(await response.text()).toBe("from mcp");
    expect(mcp.seen.map((a) => a.clientId)).toEqual(["test"]);
  });

  it("serves the protected resource metadata, naming Authentik", async () => {
    const app = createApp({ mcp: recordingHandler(), verifier, auth });
    const response = await app.request(metadataUrl);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resource: "https://memory.test/mcp",
      authorization_servers: [issuer],
    });
  });

  it("answers other paths with 404", async () => {
    const app = createApp({ mcp: recordingHandler(), verifier, auth });
    expect((await app.request("/")).status).toBe(404);
    expect((await app.request("/mcp/x")).status).toBe(404);
    expect(
      (await app.request("/.well-known/oauth-protected-resource/other")).status,
    ).toBe(404);
  });
});

describe("end to end", () => {
  const reader: MemoryReader = {
    index: async () => "# Agent memory\n",
    list: async () => [],
    read: async () => "",
    search: async () => ({ matches: [], truncated: false }),
  };

  function connect(token: string): Promise<Client> {
    const mcp = createMcpHandler(() => {
      const server = new McpServer({ name: "memory-mcp", version: "0.0.0" });
      registerTools(server, reader);
      return server;
    });
    const app = createApp({ mcp, verifier, auth });
    const transport = new StreamableHTTPClientTransport(
      new URL("http://memory.test/mcp"),
      {
        fetch: async (input, init) => app.request(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      },
    );
    const client = new Client({ name: "test", version: "0.0.0" });
    return client.connect(transport).then(() => client);
  }

  it("serves the tools over HTTP to an authorized client", async () => {
    const client = await connect("good");
    const result = await client.callTool({ name: "get_index", arguments: {} });
    expect(result.content).toEqual([
      { type: "text", text: "# Agent memory\n" },
    ]);
    await client.close();
  });

  it("does not let an unauthorized client connect", async () => {
    await expect(connect("bad")).rejects.toThrow();
  });
});
