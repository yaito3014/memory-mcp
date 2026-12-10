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

Node 26 runs the TypeScript sources directly. `MEMORY_ROOT` names the checkout.
Linux only: the containment check reads `/proc/self/fd`.

```sh
npm ci
MEMORY_ROOT=~/.agent-memory npm start   # MCP over stdio
```

For example, in Claude Code:

```sh
claude mcp add memory --env MEMORY_ROOT=$HOME/.agent-memory -- node /path/to/memory-mcp/src/main.ts
```

## Develop

```sh
npm test
npm run lint        # eslint and dependency-cruiser
npm run typecheck
npm run format
```

`src/store` reads the checkout and owns the path checks; `src/tools` defines
the MCP tools against an interface of its own; `src/main.ts` wires them up.
