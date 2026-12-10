import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";

/** What the tools need from the memory; rejections carry a message that is safe to show. */
export interface MemoryReader {
  index(): Promise<string>;
  list(): Promise<
    { path: string; name: string; description: string; aliases: string[] }[]
  >;
  read(path: string): Promise<string>;
  search(
    query: string,
    limit: number,
  ): Promise<{
    matches: { path: string; line: number; text: string }[];
    truncated: boolean;
  }>;
}

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

async function answer(produce: () => Promise<string>): Promise<CallToolResult> {
  try {
    return { content: [{ type: "text", text: await produce() }] };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The memory could not be read";
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

export function registerTools(server: McpServer, memory: MemoryReader): void {
  server.registerTool(
    "get_index",
    {
      title: "Memory index",
      description:
        "Returns AGENTS.md of the user's agent memory: how to use and write the memory, the " +
        "rules that always apply, and an index of the memory files. Call this first. Entries " +
        "marked [stated] are facts the user stated themselves.",
      annotations: readOnly,
    },
    () => answer(() => memory.index()),
  );

  server.registerTool(
    "list_files",
    {
      title: "List memory files",
      description:
        "Lists the memory files (profile.md, preferences.md, areas/*.md, topics/*.md) as JSON, " +
        "with each file's path, name, one-line description and aliases.",
      annotations: readOnly,
    },
    () => answer(async () => JSON.stringify(await memory.list(), null, 2)),
  );

  server.registerTool(
    "read_file",
    {
      title: "Read a memory file",
      description:
        "Returns one memory file, frontmatter included. Only profile.md, preferences.md, " +
        "areas/<name>.md and topics/<name>.md can be read; take paths from list_files.",
      inputSchema: z.object({
        path: z
          .string()
          .describe("Repository-relative path, e.g. areas/lore.md"),
      }),
      annotations: readOnly,
    },
    ({ path }) => answer(() => memory.read(path)),
  );

  server.registerTool(
    "search",
    {
      title: "Search the memory",
      description:
        "Finds lines in the memory files, frontmatter (descriptions, aliases) included, that " +
        "contain the query as a case-insensitive substring; Japanese needs no word breaks. " +
        "Returns one match per line as path:line: text.",
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        limit: z.number().int().min(1).max(200).default(50),
      }),
      annotations: readOnly,
    },
    ({ query, limit }) =>
      answer(async () => {
        const { matches, truncated } = await memory.search(query, limit);
        if (matches.length === 0) return "No matches";
        const lines = matches.map((m) => `${m.path}:${m.line}: ${m.text}`);
        if (truncated) lines.push("(more matches; narrow the query)");
        return lines.join("\n");
      }),
  );
}
