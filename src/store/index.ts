import { StoreError } from "./error.ts";
import { isMemoryPath, listPaths, readFile } from "./files.ts";
import { readFrontmatter } from "./frontmatter.ts";

export { StoreError, type StoreErrorKind } from "./error.ts";

export interface MemoryFileInfo {
  path: string;
  name: string;
  description: string;
  aliases: string[];
}

export interface SearchMatch {
  path: string;
  line: number;
  text: string;
}

export interface SearchResult {
  matches: SearchMatch[];
  truncated: boolean;
}

/** Read access to an agent-memory checkout. Every rejection is a StoreError. */
export interface Store {
  index(): Promise<string>;
  list(): Promise<MemoryFileInfo[]>;
  read(path: string): Promise<string>;
  search(query: string, limit?: number): Promise<SearchResult>;
}

const DEFAULT_LIMIT = 50;

export function openStore(root: string): Store {
  async function read(path: string): Promise<string> {
    if (!isMemoryPath(path))
      throw new StoreError("not_allowed", `Not a memory file: ${path}`);
    return readFile(root, path);
  }

  async function files(): Promise<{ path: string; text: string }[]> {
    const paths = await listPaths(root);
    const read = await Promise.all(
      paths.map((path) =>
        readFile(root, path).then(
          (text) => ({ path, text }),
          () => null,
        ),
      ),
    );
    return read.filter((file) => file !== null);
  }

  return {
    index: () => readFile(root, "AGENTS.md"),

    read,

    async list() {
      return (await files()).map(({ path, text }) => {
        const frontmatter = readFrontmatter(text);
        return {
          path,
          name:
            frontmatter.name ??
            (path.split("/").at(-1) ?? path).replace(/\.md$/, ""),
          description: frontmatter.description ?? "",
          aliases: frontmatter.aliases,
        };
      });
    },

    async search(query, limit = DEFAULT_LIMIT) {
      const needle = query.trim().toLowerCase();
      if (needle === "") throw new StoreError("invalid", "The query is blank");
      if (!Number.isInteger(limit) || limit < 1) {
        throw new StoreError("invalid", "The limit must be a positive integer");
      }
      const matches: SearchMatch[] = [];
      for (const { path, text } of await files()) {
        for (const [index, line] of text.split(/\r?\n/).entries()) {
          if (!line.toLowerCase().includes(needle)) continue;
          if (matches.length === limit) return { matches, truncated: true };
          matches.push({ path, line: index + 1, text: line });
        }
      }
      return { matches, truncated: false };
    },
  };
}
