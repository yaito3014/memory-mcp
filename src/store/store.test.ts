import { chmod, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  memoryFile,
  memoryRepo,
  tempDir,
  type TempDir,
} from "../testing/repo.ts";
import { openStore, StoreError, type Store } from "./index.ts";

let repo: TempDir;
let outside: TempDir;
let store: Store;

beforeEach(async () => {
  repo = await memoryRepo();
  outside = await tempDir();
  await outside.write("secret.md", "- [stated] outside the repository\n");
  store = openStore(repo.path);
});

afterEach(async () => {
  await repo.remove();
  await outside.remove();
});

async function refusal(promise: Promise<unknown>): Promise<StoreError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StoreError);
  return error as StoreError;
}

describe("index", () => {
  it("returns AGENTS.md", async () => {
    expect(await store.index()).toBe("# Agent memory\n\nindex body\n");
  });

  it("refuses AGENTS.md when it is a symlink", async () => {
    await rm(join(repo.path, "AGENTS.md"));
    await repo.link("AGENTS.md", join(outside.path, "secret.md"));
    expect((await refusal(store.index())).kind).toBe("not_allowed");
  });
});

describe("read", () => {
  it.each([
    "profile.md",
    "preferences.md",
    "areas/lore.md",
    "topics/principles.md",
  ])("returns %s", async (path) => {
    expect(await store.read(path)).toContain("- [stated]");
  });

  it.each([
    "",
    "AGENTS.md",
    "README.md",
    "inbox/export.md",
    "prompts/merge.md",
    "areas/notes.txt",
    "areas",
    "areas/",
    "areas/sub/x.md",
    "areas/.hidden.md",
    "areas/../profile.md",
    "./profile.md",
    "../secret.md",
    "/etc/passwd",
    "areas\\lore.md",
    "areas//lore.md",
    "profile.md\0",
  ])("refuses %j", async (path) => {
    const error = await refusal(store.read(path));
    expect(error.kind).toBe("not_allowed");
    expect(error.message).not.toContain(repo.path);
  });

  it("reports a missing file as not found", async () => {
    const error = await refusal(store.read("areas/missing.md"));
    expect(error.kind).toBe("not_found");
    expect(error.message).not.toContain(repo.path);
  });

  it("refuses a file symlinked outside the repository", async () => {
    await repo.link("areas/evil.md", join(outside.path, "secret.md"));
    expect((await refusal(store.read("areas/evil.md"))).kind).toBe(
      "not_allowed",
    );
  });

  it("refuses a file symlinked inside the repository", async () => {
    await repo.link("topics/alias.md", join(repo.path, "profile.md"));
    expect((await refusal(store.read("topics/alias.md"))).kind).toBe(
      "not_allowed",
    );
  });

  it("refuses a file under a directory symlinked outside the repository", async () => {
    await rm(join(repo.path, "topics"), { recursive: true });
    await repo.link("topics", outside.path);
    expect((await refusal(store.read("topics/secret.md"))).kind).toBe(
      "not_allowed",
    );
  });

  it("refuses a directory named like a file", async () => {
    await mkdir(join(repo.path, "areas/dir.md"));
    expect((await refusal(store.read("areas/dir.md"))).kind).toBe(
      "not_allowed",
    );
  });
});

describe("list", () => {
  it("lists the memory files with their frontmatter", async () => {
    expect(await store.list()).toEqual([
      {
        path: "preferences.md",
        name: "preferences",
        description: "How to answer",
        aliases: [],
      },
      {
        path: "profile.md",
        name: "profile",
        description: "Who the user is",
        aliases: [],
      },
      {
        path: "areas/lore.md",
        name: "lore",
        description: "Self-hosted Lore server",
        aliases: ["ロア"],
      },
      {
        path: "areas/streaming.md",
        name: "streaming",
        description: "配信の取り組み",
        aliases: [],
      },
      {
        path: "topics/principles.md",
        name: "principles",
        description: "Working principles",
        aliases: [],
      },
    ]);
  });

  it("reports an unreadable directory without its absolute path", async () => {
    await chmod(join(repo.path, "areas"), 0o000);
    try {
      const error = await refusal(store.list());
      expect(error.kind).toBe("unavailable");
      expect(error.message).not.toContain(repo.path);
    } finally {
      await chmod(join(repo.path, "areas"), 0o755);
    }
  });

  it("skips symlinks and files without frontmatter fall back to their name", async () => {
    await repo.link("areas/evil.md", join(outside.path, "secret.md"));
    await repo.write("topics/plain.md", "- [stated] no frontmatter\n");
    const paths = (await store.list()).map((f) => f.path);
    expect(paths).not.toContain("areas/evil.md");
    expect(await store.list()).toContainEqual({
      path: "topics/plain.md",
      name: "plain",
      description: "",
      aliases: [],
    });
  });

  it("reads frontmatter written with CRLF line endings", async () => {
    await repo.write(
      "topics/crlf.md",
      memoryFile("crlf-name", "Saved on Windows", "- [stated] x", [
        "alt",
      ]).replaceAll("\n", "\r\n"),
    );
    expect(await store.list()).toContainEqual({
      path: "topics/crlf.md",
      name: "crlf-name",
      description: "Saved on Windows",
      aliases: ["alt"],
    });
  });

  it("lists nothing under a missing directory", async () => {
    await rm(join(repo.path, "topics"), { recursive: true });
    const paths = (await store.list()).map((f) => f.path);
    expect(paths).not.toContain("topics/principles.md");
    expect(paths).toContain("areas/lore.md");
  });
});

describe("search", () => {
  it("matches body lines case-insensitively, with line numbers", async () => {
    expect(await store.search("KAGUYA")).toEqual({
      matches: [
        {
          path: "areas/lore.md",
          line: 7,
          text: "- [stated] Runs Lore on kaguya",
        },
      ],
      truncated: false,
    });
  });

  it("matches frontmatter, including aliases", async () => {
    const { matches } = await store.search("ロア");
    expect(matches).toEqual([
      { path: "areas/lore.md", line: 5, text: "aliases: [ロア]" },
    ]);
  });

  it("returns CRLF lines without the carriage return", async () => {
    await repo.write(
      "topics/crlf.md",
      memoryFile("crlf", "Saved on Windows", "- [stated] carriage").replaceAll(
        "\n",
        "\r\n",
      ),
    );
    const { matches } = await store.search("carriage");
    expect(matches).toEqual([
      { path: "topics/crlf.md", line: 7, text: "- [stated] carriage" },
    ]);
  });

  it("matches Japanese substrings", async () => {
    const { matches } = await store.search("配信");
    expect(matches.map((m) => [m.path, m.line])).toEqual([
      ["areas/streaming.md", 3],
      ["areas/streaming.md", 7],
    ]);
  });

  it("does not search files outside the memory files", async () => {
    expect((await store.search("secret")).matches).toEqual([]);
    expect((await store.search("raw export")).matches).toEqual([]);
    expect((await store.search("index body")).matches).toEqual([]);
  });

  it("does not follow symlinks", async () => {
    await repo.link("areas/evil.md", join(outside.path, "secret.md"));
    expect((await store.search("outside the repository")).matches).toEqual([]);
  });

  it("stops at the limit and says so", async () => {
    const result = await store.search("[stated]", 2);
    expect(result.matches).toHaveLength(2);
    expect(result.truncated).toBe(true);
  });

  it("refuses a blank query", async () => {
    expect((await refusal(store.search("  "))).kind).toBe("invalid");
  });
});
