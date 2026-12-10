import { randomBytes } from "node:crypto";
import { proposalsRepository, type GitHubAppOptions } from "./github.ts";
import { proposalPath, renderProposal, type Proposal } from "./render.ts";

export type { Proposal, ProposedFile } from "./render.ts";

export interface GitHubProposalsOptions extends GitHubAppOptions {
  random?: () => string;
}

/**
 * Stores each proposal as a new file in a repository of its own, for the user to
 * review and merge into the memory with agent-memory's prompts/proposals.md.
 */
export function githubProposals(options: GitHubProposalsOptions) {
  const repository = proposalsRepository(options);
  const now = options.now ?? (() => new Date());
  const random = options.random ?? (() => randomBytes(3).toString("hex"));
  return {
    async propose(proposal: Proposal): Promise<string> {
      const path = proposalPath(proposal.source, now(), random());
      try {
        await repository.create(
          path,
          renderProposal(proposal),
          `Propose facts from ${proposal.source}`,
        );
      } catch (error) {
        console.error(`proposal ${path} failed:`, error);
        throw new Error("The proposal could not be saved", { cause: error });
      }
      return path;
    },
  };
}
