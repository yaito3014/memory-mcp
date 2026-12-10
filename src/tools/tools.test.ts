import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  registerTools,
  type MemoryProposer,
  type MemoryReader,
  type Proposal,
} from "./index.ts";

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

async function connect(proposer?: MemoryProposer): Promise<Client> {
  const server = new McpServer({ name: "memory-mcp", version: "0.0.0" });
  registerTools(server, reader, proposer);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const connected = new Client({ name: "test", version: "0.0.0" });
  await connected.connect(clientSide);
  return connected;
}

beforeEach(async () => {
  client = await connect();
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

describe("propose_facts", () => {
  let proposals: Proposal[];
  let failure: Error | undefined;

  beforeEach(async () => {
    await client.close();
    proposals = [];
    failure = undefined;
    client = await connect({
      async propose(proposal) {
        if (failure) throw failure;
        proposals.push(proposal);
        return "proposals/chatgpt-20261211T120000Z-abcdef.md";
      },
    });
  });

  function propose(args: Record<string, unknown>) {
    return client.callTool({ name: "propose_facts", arguments: args });
  }

  it("is offered as a non-destructive write only when proposals are configured", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "propose_facts");
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    });
    expect(tool?.description).toContain("[stated]");

    const plain = await connect();
    const names = (await plain.listTools()).tools.map((t) => t.name);
    await plain.close();
    expect(names).not.toContain("propose_facts");
  });

  it("proposes facts for an existing file under its current frontmatter", async () => {
    const result = await propose({
      source: "chatgpt",
      files: [{ path: "areas/lore.md", facts: ["Moved Lore to kaguya"] }],
    });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain(
      "proposals/chatgpt-20261211T120000Z-abcdef.md",
    );
    expect(proposals).toEqual([
      {
        source: "chatgpt",
        files: [
          {
            path: "areas/lore.md",
            name: "lore",
            description: "Lore server",
            aliases: ["ロア"],
            facts: ["Moved Lore to kaguya"],
          },
        ],
      },
    ]);
  });

  it("proposes a new file with the given description and aliases", async () => {
    await propose({
      source: "claude-ai",
      files: [
        {
          path: "topics/tea.md",
          description: "Tea preferences",
          aliases: ["お茶"],
          facts: ["Drinks sencha"],
        },
      ],
    });
    expect(proposals[0]?.files).toEqual([
      {
        path: "topics/tea.md",
        name: "tea",
        description: "Tea preferences",
        aliases: ["お茶"],
        facts: ["Drinks sencha"],
      },
    ]);
  });

  it("drops a [stated] marker the caller already wrote", async () => {
    await propose({
      source: "chatgpt",
      files: [
        {
          path: "areas/lore.md",
          facts: ["- [stated] One", "[stated] Two", "  Three  "],
        },
      ],
    });
    expect(proposals[0]?.files[0]?.facts).toEqual(["One", "Two", "Three"]);
  });

  it("takes empty new-file fields and a trailing newline on an existing file", async () => {
    const result = await propose({
      source: "chatgpt",
      files: [
        {
          path: "areas/lore.md",
          description: "",
          aliases: [],
          facts: ["One\n"],
        },
      ],
    });
    expect(result.isError).toBeFalsy();
    expect(proposals[0]?.files[0]).toMatchObject({
      description: "Lore server",
      facts: ["One"],
    });
  });

  it.each([
    [
      "a path outside the memory files",
      { path: "../secret.md", facts: ["x"] },
      "Not a memory file: ../secret.md",
    ],
    [
      "a slug that is not lowercase-hyphenated",
      { path: "areas/Lore Server.md", description: "d", facts: ["x"] },
      "Not a memory file: areas/Lore Server.md",
    ],
    [
      "a new file without a description",
      { path: "topics/tea.md", facts: ["x"] },
      "topics/tea.md is a new file; give it a description",
    ],
    [
      "a description for an existing file",
      { path: "areas/lore.md", description: "d", facts: ["x"] },
      "areas/lore.md exists; description and aliases apply only to new files",
    ],
    [
      "a fact spanning lines",
      { path: "areas/lore.md", facts: ["one\ntwo"] },
      "Each fact must be one line",
    ],
  ])("refuses %s", async (_, file, message) => {
    const result = await propose({ source: "chatgpt", files: [file] });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain(message);
    expect(proposals).toEqual([]);
  });

  it("refuses the same path twice", async () => {
    const file = { path: "areas/lore.md", facts: ["x"] };
    const result = await propose({ source: "chatgpt", files: [file, file] });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("areas/lore.md is listed twice");
  });

  it("refuses a source that is not a lowercase name", async () => {
    const result = await propose({
      source: "Chat GPT",
      files: [{ path: "areas/lore.md", facts: ["x"] }],
    });
    expect(result.isError).toBe(true);
    expect(proposals).toEqual([]);
  });

  it("reports a failed save as a tool error", async () => {
    failure = new Error("The proposal could not be saved");
    const result = await propose({
      source: "chatgpt",
      files: [{ path: "areas/lore.md", facts: ["x"] }],
    });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("The proposal could not be saved");
  });
});
