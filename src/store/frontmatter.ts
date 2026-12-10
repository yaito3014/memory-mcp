import { parse } from "yaml";

export interface Frontmatter {
  name?: string;
  description?: string;
  aliases: string[];
}

function fields(raw: string): Record<string, unknown> {
  const text = raw.replaceAll("\r\n", "\n");
  if (!text.startsWith("---\n")) return {};
  const end = text.indexOf("\n---", 3);
  if (end === -1) return {};
  try {
    const data: unknown = parse(text.slice(4, end));
    return typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const scalar = (value: unknown): value is string | number =>
  typeof value === "string" || typeof value === "number";

/** Reads the fields the index needs; a missing or malformed block yields no fields. */
export function readFrontmatter(text: string): Frontmatter {
  const data = fields(text);
  return {
    ...(scalar(data.name) && { name: String(data.name) }),
    ...(scalar(data.description) && { description: String(data.description) }),
    aliases: Array.isArray(data.aliases)
      ? data.aliases.filter(scalar).map(String)
      : [],
  };
}
