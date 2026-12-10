# memory-mcp

An MCP server that exposes the user's agent memory, a checkout of
[agent-memory](https://github.com/yaito3014/agent-memory), to chat apps.

## Tools

All tools are read-only and reach only the memory files: `profile.md`,
`preferences.md`, `areas/*.md` and `topics/*.md` (plus `AGENTS.md` for
`get_index`). Paths through `..`, absolute paths and symlinks are refused.

| Tool         | Returns                                                        |
| ------------ | -------------------------------------------------------------- |
| `get_index`  | `AGENTS.md`: the writing rules, always-on facts and file index |
| `list_files` | Each memory file's path, name, description and aliases as JSON |
| `read_file`  | One memory file, frontmatter included                          |
| `search`     | Lines containing a case-insensitive substring, as `path:line`  |

## Run

Node 26 runs the TypeScript sources directly. `MEMORY_ROOT` names the checkout;
it may be a symlink that is repointed while the server runs, as git-sync does.
Linux only: the containment check reads `/proc/self/fd`.

Over stdio, for a local agent:

```sh
npm ci
MEMORY_ROOT=~/.agent-memory npm run start:stdio
```

For example, in Claude Code:

```sh
claude mcp add memory --env MEMORY_ROOT=$HOME/.agent-memory -- node /path/to/memory-mcp/src/main.ts stdio
```

Over Streamable HTTP, at `/mcp` behind a bearer token of at least 32
characters, with an unauthenticated `/healthz`:

```sh
MEMORY_ROOT=~/.agent-memory MEMORY_MCP_TOKEN=$(openssl rand -hex 24) npm start   # PORT defaults to 8080
```

The image (`ghcr.io/yaito3014/memory-mcp:<version>`) runs HTTP mode. CI publishes
it on push to `main` when `package.json`'s version is new; bump the version to
release.

## Develop

```sh
npm test
npm run lint        # eslint and dependency-cruiser
npm run typecheck
npm run format
```

`src/store` reads the checkout and owns the path checks; `src/tools` defines
the MCP tools against an interface of its own; `src/http` serves `/mcp` behind
a bearer-token gate; `src/auth` verifies the token; `src/main.ts` wires them up.
