import { generateKeyPairSync } from "node:crypto";
import { importSPKI, jwtVerify } from "jose";
import { beforeEach, describe, expect, it } from "vitest";
import { githubProposals } from "./index.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  // GitHub hands out App keys in PKCS#1.
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const appKey = await importSPKI(publicKey, "RS256");

const proposal = {
  source: "chatgpt",
  files: [
    {
      path: "areas/lore.md",
      name: "lore",
      description: "Lore server",
      aliases: [],
      facts: ["Moved Lore to kaguya"],
    },
  ],
};

interface Call {
  method: string;
  path: string;
  auth: string;
  body: unknown;
}

/** Just enough of the GitHub REST API, for one App installed on owner/proposals. */
function fakeGitHub() {
  const state = {
    files: new Map<string, { message: string; text: string }>(),
    calls: [] as Call[],
    tokensIssued: 0,
    tokenLifetimeMs: 60 * 60 * 1000,
    failContents: [] as number[],
    now: new Date("2026-12-11T12:00:00Z"),
  };

  async function appAuthorized(auth: string): Promise<boolean> {
    const jwt = auth.replace(/^Bearer /, "");
    try {
      const { payload } = await jwtVerify(jwt, appKey, {
        issuer: "Iv23client",
        currentDate: state.now,
        algorithms: ["RS256"],
      });
      return (payload.exp ?? 0) - (payload.iat ?? 0) <= 600;
    } catch {
      return false;
    }
  }

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const auth = request.headers.get("authorization") ?? "";
    const body = request.body ? await request.json() : undefined;
    const { method } = request;
    const path = url.pathname;
    state.calls.push({ method, path, auth, body });
    if (url.origin !== "https://api.github.com") return json(404, {});

    if (method === "GET" && path === "/repos/owner/proposals/installation") {
      return (await appAuthorized(auth))
        ? json(200, { id: 42 })
        : json(401, {});
    }
    if (method === "POST" && path === "/app/installations/42/access_tokens") {
      if (!(await appAuthorized(auth))) return json(401, {});
      state.tokensIssued += 1;
      return json(201, {
        token: `ghs_${state.tokensIssued}`,
        expires_at: new Date(
          state.now.getTime() + state.tokenLifetimeMs,
        ).toISOString(),
      });
    }

    if (auth !== `token ghs_${state.tokensIssued}`) return json(401, {});
    const contents = /^\/repos\/owner\/proposals\/contents\/(.+)$/.exec(path);
    if (method === "PUT" && contents) {
      const failure = state.failContents.shift();
      if (failure) return json(failure, { message: "nope" });
      const { message, content } = body as Record<string, string>;
      state.files.set(contents[1] ?? "", {
        message: message ?? "",
        text: Buffer.from(content ?? "", "base64").toString("utf8"),
      });
      return json(201, {});
    }
    return json(404, {});
  }

  return { state, fetch: (request: Request) => handle(request) };
}

let github: ReturnType<typeof fakeGitHub>;
let proposals: ReturnType<typeof githubProposals>;

beforeEach(() => {
  github = fakeGitHub();
  proposals = githubProposals({
    clientId: "Iv23client",
    privateKey,
    repository: "owner/proposals",
    fetch: github.fetch,
    now: () => github.state.now,
    random: () => "a1b2c3",
  });
});

describe("githubProposals", () => {
  it("commits the proposal to the repository's default branch", async () => {
    const stored = await proposals.propose(proposal);

    expect(stored).toBe("proposals/chatgpt-20261211T120000Z-a1b2c3.md");
    const file = github.state.files.get(stored);
    expect(file?.message).toBe("Propose facts from chatgpt");
    expect(file?.text).toContain("=== areas/lore.md ===");
    expect(file?.text).toContain("- [stated] Moved Lore to kaguya");
    const put = github.state.calls.find((c) => c.method === "PUT");
    expect(put?.body).not.toHaveProperty("branch");
  });

  it("asks only for contents write on the one repository", async () => {
    await proposals.propose(proposal);
    const tokenRequest = github.state.calls.find((c) =>
      c.path.endsWith("/access_tokens"),
    );
    expect(tokenRequest?.body).toEqual({
      repositories: ["proposals"],
      permissions: { contents: "write" },
    });
  });

  it("reuses the installation token until it is about to expire", async () => {
    await proposals.propose(proposal);
    await proposals.propose(proposal);
    expect(github.state.tokensIssued).toBe(1);

    github.state.now = new Date(github.state.now.getTime() + 56 * 60 * 1000);
    await proposals.propose(proposal);
    expect(github.state.tokensIssued).toBe(2);
  });

  it("retries once when the branch moved under the write", async () => {
    github.state.failContents = [409];
    await expect(proposals.propose(proposal)).resolves.toMatch(/^proposals\//);
  });

  it("fails without GitHub's details when the write is refused", async () => {
    github.state.failContents = [403];
    await expect(proposals.propose(proposal)).rejects.toThrow(
      /^The proposal could not be saved$/,
    );
  });

  it("fails when the App is not installed on the repository", async () => {
    const other = githubProposals({
      clientId: "Iv23client",
      privateKey,
      repository: "owner/memory",
      fetch: github.fetch,
      now: () => github.state.now,
    });
    await expect(other.propose(proposal)).rejects.toThrow(
      "The proposal could not be saved",
    );
  });
});
