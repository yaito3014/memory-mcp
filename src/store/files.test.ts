import { open, rename } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { memoryRepo, tempDir, type TempDir } from "../testing/repo.ts";
import { StoreError } from "./error.ts";
import { readFile } from "./files.ts";

let repo: TempDir;
let outside: TempDir;

beforeEach(async () => {
  repo = await memoryRepo();
  outside = await tempDir();
  await outside.write("lore.md", "- [stated] outside the repository\n");
});

afterEach(async () => {
  await repo.remove();
  await outside.remove();
});

it("refuses a file opened while a directory was briefly swapped for a symlink", async () => {
  const areas = join(repo.path, "areas");
  const swappedOpen: typeof open = async (...args) => {
    await rename(areas, `${areas}.real`);
    await repo.link("areas", outside.path);
    try {
      return await open(...args);
    } finally {
      await rename(areas, `${areas}.link`);
      await rename(`${areas}.real`, areas);
    }
  };

  const error = await readFile(repo.path, "areas/lore.md", swappedOpen).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).kind).toBe("not_allowed");
});

it("reads consistently when the root is a symlink switched after the open", async () => {
  // git-sync publishes each update by repointing a symlink to a new worktree.
  const links = await tempDir();
  try {
    const root = join(links.path, "checkout");
    await links.link("checkout", repo.path);
    const next = await memoryRepo();
    try {
      const switchingOpen: typeof open = async (...args) => {
        const handle = await open(...args);
        await rename(join(links.path, "checkout"), join(links.path, "old"));
        await links.link("checkout", next.path);
        return handle;
      };
      expect(await readFile(root, "areas/lore.md", switchingOpen)).toContain(
        "Runs Lore on kaguya",
      );
    } finally {
      await next.remove();
    }
  } finally {
    await links.remove();
  }
});
