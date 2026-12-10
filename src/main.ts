import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { openStore } from "#store";
import { registerTools } from "#tools";
import pkg from "../package.json" with { type: "json" };

const root = process.env.MEMORY_ROOT;
if (!root) {
  console.error("MEMORY_ROOT must name the agent-memory checkout");
  process.exit(2);
}

const server = new McpServer({ name: "memory-mcp", version: pkg.version });
registerTools(server, openStore(root));
await server.connect(new StdioServerTransport());
