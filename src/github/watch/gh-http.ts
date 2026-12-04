export interface GhResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
  error?: string;
}

export type GhGet = (path: string) => Promise<GhResponse>;

export function parseGhInclude(
  stdout: string,
  code: number,
  stderr = "",
): GhResponse {
  const m = /^HTTP\/[\d.]+ (\d{3})[^\n]*\r?\n/.exec(stdout);
  if (!m)
    return {
      status: 0,
      headers: {},
      body: null,
      error:
        (stderr || stdout)
          .trim()
          .split("\n")
          .slice(-2)
          .join(" ")
          .slice(0, 300) || `gh exited ${code} with no answer`,
    };
  const rest = stdout.slice(m[0].length);
  const split = /\r?\n\r?\n/.exec(rest);
  const head = split ? rest.slice(0, split.index) : rest;
  const raw = split ? rest.slice(split.index + split[0].length) : "";
  const headers: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0)
      headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  let body: unknown = null;
  try {
    body = raw.trim() ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  return { status: Number(m[1]), headers, body };
}

export function ghGet(
  run: (
    args: string[],
  ) => Promise<{ code: number; stdout: string; stderr: string }>,
): GhGet {
  return async (path) => {
    const r = await run(["api", "-i", path]);
    return parseGhInclude(r.stdout, r.code, r.stderr);
  };
}

export type GhGraphql = (query: string) => Promise<GhResponse>;

export function ghGraphql(
  run: (
    args: string[],
  ) => Promise<{ code: number; stdout: string; stderr: string }>,
): GhGraphql {
  return async (query) => {
    const r = await run(["api", "-i", "graphql", "-f", `query=${query}`]);
    return parseGhInclude(r.stdout, r.code, r.stderr);
  };
}
