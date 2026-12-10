import { constants } from "node:fs";
import { lstat, open, readdir, readlink, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import { StoreError } from "./error.ts";

const TOP_LEVEL = ["preferences.md", "profile.md"];
const DIRECTORIES = ["areas", "topics"];
const FILE_NAME = /^[^.\\/\0][^\\/\0]*\.md$/;

/** Whether `path` names a memory file by shape alone; the filesystem is checked by readFile. */
export function isMemoryPath(path: string): boolean {
  if (TOP_LEVEL.includes(path)) return true;
  const parts = path.split("/");
  return (
    parts.length === 2 &&
    DIRECTORIES.includes(parts[0] ?? "") &&
    FILE_NAME.test(parts[1] ?? "")
  );
}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error
    ? String(error.code)
    : undefined;
}

function unavailable(path: string): StoreError {
  return new StoreError("unavailable", `Could not read ${path}`);
}

/**
 * Reads `path` (repository-relative, already shaped like a memory file or AGENTS.md) as a
 * regular file reached through real directories only: no component may be a symlink.
 * Requires Linux's /proc. `openFile` lets tests act at the moment of the open.
 */
export async function readFile(
  root: string,
  path: string,
  openFile: typeof open = open,
): Promise<string> {
  const refused = new StoreError("not_allowed", `Not a memory file: ${path}`);
  // Resolved once, so a root symlink repointed mid-read (git-sync publishing an
  // update) cannot make the checks below compare two different checkouts.
  const base = await realpath(root).catch(() => {
    throw unavailable(path);
  });
  const parts = path.split("/");
  let current = base;
  for (const directory of parts.slice(0, -1)) {
    current = join(current, directory);
    const stat = await lstat(current).catch((e: unknown) => {
      if (errorCode(e) === "ENOENT") return null;
      throw unavailable(path);
    });
    if (stat === null)
      throw new StoreError("not_found", `No such memory file: ${path}`);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw refused;
  }
  const file = join(base, ...parts);

  // O_NOFOLLOW refuses a symlink in the last component even if it appeared after the checks above.
  const handle = await openFile(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  ).catch((e: unknown) => {
    const code = errorCode(e);
    if (code === "ENOENT")
      throw new StoreError("not_found", `No such memory file: ${path}`);
    if (code === "ELOOP" || code === "ENOTDIR") throw refused;
    throw unavailable(path);
  });
  try {
    if (!(await handle.stat()).isFile()) throw refused;
    // Checked on the open descriptor, not the path name: a directory swapped for a
    // symlink between the checks above and the open may be swapped back by now.
    const opened = await readlink(`/proc/self/fd/${handle.fd}`);
    if (!opened.startsWith(base + sep)) throw refused;
    return await handle.readFile({ encoding: "utf8" });
  } catch (e) {
    throw e instanceof StoreError ? e : unavailable(path);
  } finally {
    await handle.close();
  }
}

/** The memory files present, in a stable order: top-level files, then each directory's. */
export async function listPaths(root: string): Promise<string[]> {
  const top = [];
  for (const name of TOP_LEVEL) {
    const stat = await lstat(join(root, name)).catch(() => null);
    if (stat?.isFile()) top.push(name);
  }
  const nested = [];
  for (const directory of DIRECTORIES) {
    const stat = await lstat(join(root, directory)).catch(() => null);
    if (!stat?.isDirectory()) continue;
    const entries = await readdir(join(root, directory), {
      withFileTypes: true,
    }).catch(() => {
      throw unavailable(`${directory}/`);
    });
    nested.push(
      ...entries
        .filter((entry) => entry.isFile() && FILE_NAME.test(entry.name))
        .map((entry) => `${directory}/${entry.name}`)
        .sort(),
    );
  }
  return [...top, ...nested];
}
