import { Document, isSeq } from "yaml";

export interface ProposedFile {
  path: string;
  name: string;
  description: string;
  aliases: string[];
  facts: string[];
}

export interface Proposal {
  source: string;
  files: ProposedFile[];
}

function frontmatter(file: ProposedFile, source: string): string {
  const document = new Document({
    name: file.name,
    description: file.description,
    sources: [source],
    aliases: file.aliases,
  });
  // Flow sequences, as in the memory files themselves.
  for (const key of ["sources", "aliases"]) {
    const node = document.get(key, true);
    if (isSeq(node)) node.flow = true;
  }
  return document.toString({ lineWidth: 0 });
}

/** The proposal in prompts/export.md's format, so prompts/merge.md takes it as it is. */
export function renderProposal({ source, files }: Proposal): string {
  return files
    .map((file) =>
      [
        `=== ${file.path} ===`,
        "---",
        frontmatter(file, source).trimEnd(),
        "---",
        ...file.facts.map((fact) => `- [stated] ${fact}`),
        "",
      ].join("\n"),
    )
    .join("\n");
}

export function proposalPath(
  source: string,
  now: Date,
  random: string,
): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return `proposals/${source}-${stamp}-${random}.md`;
}
