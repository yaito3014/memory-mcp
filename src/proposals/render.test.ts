import { describe, expect, it } from "vitest";
import { proposalPath, renderProposal } from "./render.ts";

describe("renderProposal", () => {
  it("writes each file in the export format that prompts/merge.md reads", () => {
    expect(
      renderProposal({
        source: "chatgpt",
        files: [
          {
            path: "areas/lore.md",
            name: "lore",
            description: "Lore server",
            aliases: ["ロア", "loreserver"],
            facts: ["Moved Lore to kaguya", "Uses Authentik"],
          },
          {
            path: "topics/tea.md",
            name: "tea",
            description: "Tea preferences",
            aliases: [],
            facts: ["Drinks sencha"],
          },
        ],
      }),
    ).toBe(
      [
        "=== areas/lore.md ===",
        "---",
        "name: lore",
        "description: Lore server",
        "sources: [ chatgpt ]",
        "aliases: [ ロア, loreserver ]",
        "---",
        "- [stated] Moved Lore to kaguya",
        "- [stated] Uses Authentik",
        "",
        "=== topics/tea.md ===",
        "---",
        "name: tea",
        "description: Tea preferences",
        "sources: [ chatgpt ]",
        "aliases: []",
        "---",
        "- [stated] Drinks sencha",
        "",
      ].join("\n"),
    );
  });

  it("quotes frontmatter values that YAML would otherwise misread", () => {
    const text = renderProposal({
      source: "chatgpt",
      files: [
        {
          path: "topics/x.md",
          name: "x",
          description: "key: value # not a comment",
          aliases: ["[a]", "b, c"],
          facts: ["f"],
        },
      ],
    });
    expect(text).toContain('description: "key: value # not a comment"');
    expect(text).toContain('aliases: [ "[a]", "b, c" ]');
  });
});

describe("proposalPath", () => {
  it("names the file after the source and the UTC time", () => {
    expect(
      proposalPath("chatgpt", new Date("2026-12-11T12:34:56.789Z"), "a1b2c3"),
    ).toBe("proposals/chatgpt-20261211T123456Z-a1b2c3.md");
  });
});
