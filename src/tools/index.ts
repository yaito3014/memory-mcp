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

/** A file's worth of proposed facts, frontmatter complete. */
export interface ProposedFile {
  path: string;
  name: string;
  description: string;
  aliases: string[];
  facts: string[];
}

export interface Proposal {
  source: string;
  files: ProposedFile[];
}

/** Stores a proposal for the user to review; resolves to where it was stored. */
export interface MemoryProposer {
  propose(proposal: Proposal): Promise<string>;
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

// New files get slugs of lowercase letters, digits and hyphens, like the existing ones.
const PROPOSABLE =
  /^(?:profile\.md|preferences\.md|(?:areas|topics)\/[a-z0-9]+(?:-[a-z0-9]+)*\.md)$/;
const STATED = /^(?:-\s*)?\[stated\]\s*/;

const proposedFile = z.object({
  path: z
    .string()
    .describe("e.g. areas/lore.md; take existing paths from list_files"),
  facts: z
    .array(z.string().max(500))
    .min(1)
    .max(20)
    .describe("One fact per entry, one line each"),
  description: z
    .string()
    .max(200)
    .optional()
    .describe("New files only: the one-line summary shown in the index"),
  aliases: z
    .array(z.string().max(50))
    .max(10)
    .optional()
    .describe("New files only: other names the topic goes by"),
});

function completeFiles(
  files: z.infer<typeof proposedFile>[],
  existing: Awaited<ReturnType<MemoryReader["list"]>>,
): ProposedFile[] {
  const seen = new Set<string>();
  return files.map(({ path, facts, description, aliases }) => {
    if (!PROPOSABLE.test(path)) throw new Error(`Not a memory file: ${path}`);
    if (seen.has(path)) throw new Error(`${path} is listed twice`);
    seen.add(path);
    const cleaned = facts.map((fact) => {
      const text = fact.trim().replace(STATED, "").trim();
      if (/[\r\n]/.test(text)) throw new Error("Each fact must be one line");
      if (text === "") throw new Error("A fact is empty");
      return text;
    });
    const current = existing.find((file) => file.path === path);
    if (current) {
      if (description?.trim() || aliases?.length) {
        throw new Error(
          `${path} exists; description and aliases apply only to new files`,
        );
      }
      return { ...current, facts: cleaned };
    }
    if (!description?.trim() || /[\r\n]/.test(description)) {
      throw new Error(`${path} is a new file; give it a description`);
    }
    return {
      path,
      name: (path.split("/").at(-1) ?? path).replace(/\.md$/, ""),
      description: description.trim(),
      aliases: (aliases ?? []).map((alias) => alias.trim()).filter(Boolean),
      facts: cleaned,
    };
  });
}

export function registerTools(
  server: McpServer,
  memory: MemoryReader,
  proposer?: MemoryProposer,
): void {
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

  if (!proposer) return;
  server.registerTool(
    "propose_facts",
    {
      title: "Propose facts",
      description:
        "Proposes additions to the user's memory. Nothing changes until the user reviews and " +
        "merges the proposal. Follow AGENTS.md's writing rules (get_index): propose only facts " +
        "the user stated themselves, which are recorded as [stated]; no guesses, researched " +
        "information or your own suggestions, and never credentials, ID or account numbers. " +
        "Use the existing file whose topic or aliases match (list_files) before proposing a new " +
        "areas/<slug>.md or topics/<slug>.md, which needs a description. To correct a fact, " +
        'state the new one, e.g. "Chose X (previously Y)".',
      inputSchema: z.object({
        source: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .max(32)
          .describe("Your name in lowercase, e.g. chatgpt or claude-ai"),
        files: z.array(proposedFile).min(1).max(10),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    ({ source, files }) =>
      answer(async () => {
        const proposal = {
          source,
          files: completeFiles(files, await memory.list()),
        };
        const stored = await proposer.propose(proposal);
        const count = proposal.files.reduce((n, f) => n + f.facts.length, 0);
        return (
          `Proposed ${count} fact(s) as ${stored}. ` +
          "They reach the memory once the user reviews and merges them."
        );
      }),
  );
}
