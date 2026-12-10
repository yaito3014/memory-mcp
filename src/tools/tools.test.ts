import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerTools, type MemoryReader } from "./index.ts";

class Refusal extends Error {}

const reader: MemoryReader = {
  index: async () => "# Agent memory\n",
  list: async () => [
    {
      path: "areas/lore.md",
      name: "lore",
      description: "Lore server",
      aliases: ["ロア"],
    },
  ],
  read: async (path) => {
    if (path !== "areas/lore.md")
      throw new Refusal(`Not a memory file: ${path}`);
    return "- [stated] Runs Lore on kaguya\n";
  },
  search: async (query, limit) => ({
    matches: [
      {
        path: "areas/lore.md",
        line: 7,
        text: `matched ${query} (limit ${limit})`,
      },
    ],
    truncated: true,
  }),
};

let client: Client;

beforeEach(async () => {
  const server = new McpServer({ name: "memory-mcp", version: "0.0.0" });
  registerTools(server, reader);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientSide);
});

afterEach(async () => {
  await client.close();
});

function text(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const [first] = result.content as { type: string; text: string }[];
  return first?.text ?? "";
}

describe("tool list", () => {
  it("offers the four read-only tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_index",
      "list_files",
      "read_file",
      "search",
    ]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.description, tool.name).toBeTruthy();
    }
  });

  it("tells the caller the memory holds what the user stated", async () => {
    const { tools } = await client.listTools();
    const index = tools.find((t) => t.name === "get_index");
    expect(index?.description).toContain("[stated]");
  });
});

describe("calls", () => {
  it("get_index returns AGENTS.md", async () => {
    expect(
      text(await client.callTool({ name: "get_index", arguments: {} })),
    ).toBe("# Agent memory\n");
  });

  it("list_files returns each file's path, description and aliases", async () => {
    const result = await client.callTool({ name: "list_files", arguments: {} });
    expect(JSON.parse(text(result))).toEqual([
      {
        path: "areas/lore.md",
        name: "lore",
        description: "Lore server",
        aliases: ["ロア"],
      },
    ]);
  });

  it("read_file returns the file", async () => {
    const result = await client.callTool({
      name: "read_file",
      arguments: { path: "areas/lore.md" },
    });
    expect(text(result)).toBe("- [stated] Runs Lore on kaguya\n");
  });

  it("read_file reports a refusal as a tool error", async () => {
    const result = await client.callTool({
      name: "read_file",
      arguments: { path: "../secret.md" },
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Not a memory file: ../secret.md");
  });

  it("search returns path:line matches and says when it stopped early", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "kaguya", limit: 5 },
    });
    expect(text(result)).toBe(
      "areas/lore.md:7: matched kaguya (limit 5)\n(more matches; narrow the query)",
    );
  });

  it("search uses a default limit", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "x" },
    });
    expect(text(result)).toContain("(limit 50)");
  });
});
