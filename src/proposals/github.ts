import { createPrivateKey } from "node:crypto";
import { SignJWT } from "jose";

const API = "https://api.github.com";
// Installation tokens live an hour; a fresh one is fetched with this much left.
const RENEW_BEFORE_MS = 5 * 60 * 1000;

export interface GitHubAppOptions {
  clientId: string;
  /** The App's private key, PEM (GitHub issues PKCS#1). */
  privateKey: string;
  /** owner/name of the repository that collects proposals. */
  repository: string;
  fetch?: (request: Request) => Promise<Response>;
  now?: () => Date;
}

class GitHubError extends Error {
  constructor(what: string, response: Response) {
    super(`GitHub answered ${response.status} to ${what}`);
  }
}

/**
 * Writes files to one repository's default branch as a GitHub App. The App is installed
 * on that repository alone, so it cannot reach the memory itself.
 */
export function proposalsRepository(options: GitHubAppOptions) {
  const send = options.fetch ?? ((request: Request) => fetch(request));
  const now = options.now ?? (() => new Date());
  const key = createPrivateKey(options.privateKey);
  const name = options.repository.split("/")[1];
  const repo = `${API}/repos/${options.repository}`;
  let installation: number | undefined;
  let token: { value: string; expires: number } | undefined;

  function request(
    method: string,
    url: string,
    authorization: string,
    body?: unknown,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      authorization,
      "user-agent": "memory-mcp",
      "x-github-api-version": "2022-11-28",
    };
    if (body === undefined) return send(new Request(url, { method, headers }));
    headers["content-type"] = "application/json";
    return send(
      new Request(url, { method, headers, body: JSON.stringify(body) }),
    );
  }

  async function json<T>(what: string, response: Response): Promise<T> {
    if (!response.ok) throw new GitHubError(what, response);
    return (await response.json()) as T;
  }

  async function appJwt(): Promise<string> {
    // Backdated against clock drift, as GitHub recommends; GitHub caps the lifetime at 10 minutes.
    const issuedAt = Math.floor(now().getTime() / 1000) - 60;
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(options.clientId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 9 * 60)
      .sign(key);
  }

  async function installationToken(): Promise<string> {
    if (token && token.expires - now().getTime() > RENEW_BEFORE_MS) {
      return token.value;
    }
    const jwt = `Bearer ${await appJwt()}`;
    installation ??= (
      await json<{ id: number }>(
        "the installation lookup",
        await request("GET", `${repo}/installation`, jwt),
      )
    ).id;
    const issued = await json<{ token: string; expires_at: string }>(
      "the token request",
      await request(
        "POST",
        `${API}/app/installations/${installation}/access_tokens`,
        jwt,
        { repositories: [name], permissions: { contents: "write" } },
      ),
    );
    token = { value: issued.token, expires: Date.parse(issued.expires_at) };
    return token.value;
  }

  return {
    /** Creates `path` in a commit of its own. */
    async create(path: string, text: string, message: string): Promise<void> {
      const auth = `token ${await installationToken()}`;
      const put = () =>
        request("PUT", `${repo}/contents/${path}`, auth, {
          message,
          content: Buffer.from(text, "utf8").toString("base64"),
        });
      let response = await put();
      // 409: the branch head moved during the commit.
      if (response.status === 409) response = await put();
      if (!response.ok) throw new GitHubError("the file creation", response);
    },
  };
}
