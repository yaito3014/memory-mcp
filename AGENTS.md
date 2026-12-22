# Working on memory-mcp

The README explains the tools, the settings and the source layout. These are the
rules that are easy to break without noticing.

- This repository is public, and the memory it serves is private. Never put real
  memory content, tokens or keys in code, tests, fixtures, logs or PR text.
- Chat apps must not be able to change the memory itself. The read tools stay
  read-only, and `propose_facts` writes only to the proposals repository. Never
  install the GitHub App on agent-memory or point `MEMORY_GITHUB_REPOSITORY` at
  it.
- Do not try out `propose_facts` against the real GitHub API; the tests use a
  fake one.
- Proposals use agent-memory's export format, which its `prompts/proposals.md`
  reads. Change the two together.
- Import another feature through its `#name` entry in `package.json`, never by
  path. A feature defines the interfaces it needs, and only `src/main.ts` wires
  features together.
- Node runs the TypeScript directly, so use only syntax that can be erased: no
  enums, namespaces or parameter properties.
- Before pushing, run what CI runs: `npm run format:check`, `npm run lint`,
  `npm run typecheck` and `npm test`.
- To release, bump the version in `package.json` and `package-lock.json`; CI
  publishes the image on push to `main`. It is deployed by bumping the tag in
  yaito3014/kaguya's `docker-compose.yml`.
