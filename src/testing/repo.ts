import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export interface TempDir {
  path: string;
  write(relative: string, content: string): Promise<void>;
  link(relative: string, target: string): Promise<void>;
  remove(): Promise<void>;
}

export async function tempDir(): Promise<TempDir> {
  const path = await mkdtemp(join(tmpdir(), "memory-mcp-"));
  return {
    path,
    async write(relative, content) {
      const file = join(path, relative);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    },
    async link(relative, target) {
      const file = join(path, relative);
      await mkdir(dirname(file), { recursive: true });
      await symlink(target, file);
    },
    remove: () => rm(path, { recursive: true, force: true }),
  };
}

export function memoryFile(
  name: string,
  description: string,
  body: string,
  aliases: string[] = [],
): string {
  return [
    "---",
    `name: ${name}`,
    `description: ${description}`,
    "sources: [claude]",
    `aliases: [${aliases.join(", ")}]`,
    "---",
    body,
    "",
  ].join("\n");
}

/** A repository laid out like ~/.agent-memory, plus files that must stay hidden. */
export async function memoryRepo(): Promise<TempDir> {
  const repo = await tempDir();
  await repo.write("AGENTS.md", "# Agent memory\n\nindex body\n");
  await repo.write("README.md", "readme secret-ish\n");
  await repo.write(
    "profile.md",
    memoryFile("profile", "Who the user is", "- [stated] Example profile fact"),
  );
  await repo.write(
    "preferences.md",
    memoryFile("preferences", "How to answer", "- [stated] Example preference"),
  );
  await repo.write(
    "areas/lore.md",
    memoryFile(
      "lore",
      "Self-hosted Lore server",
      "- [stated] Runs Lore on kaguya",
      ["ロア"],
    ),
  );
  await repo.write(
    "areas/streaming.md",
    memoryFile(
      "streaming",
      "配信の取り組み",
      "- [stated] 配信サーバーは iroha",
    ),
  );
  await repo.write(
    "topics/principles.md",
    memoryFile("principles", "Working principles", "- [stated] Tests first"),
  );
  await repo.write("areas/notes.txt", "not markdown\n");
  await repo.write("inbox/export.md", "- raw export from another assistant\n");
  await repo.write("prompts/merge.md", "merge prompt\n");
  return repo;
}
