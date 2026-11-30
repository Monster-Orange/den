
import type { AliasResolver } from "./alias.js";
import type {
  Confidence,
  DerivedEdge,
  EdgeKind,
  ScannedFile,
  ScannedRepo,
} from "./types.js";
import { evidenceAt, isCommentedLine, lineNumberAt } from "./text.js";

const SDK_FILES = /(^|\/)(package\.json|go\.mod|pyproject\.toml)$/;
const ENV_FILES = /(^|\/)(stack\.yml|\.env)/;
const IAC_FILE = /\.py$/;

const URL_KEY =
  /\b([A-Z0-9_]+?)_(API_URL|SERVICE_URL|JWKS_URL|BASE_URL|INTERNAL_URL|ENDPOINT_URL|ENDPOINT|URL|HOST|BASE)\b/g;
const URL_VALUE = /https?:\/\/([a-z0-9][a-z0-9.-]*)/g;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const goSdk = (orgs: string[]) =>
  orgs.length
    ? new RegExp(
        `github\\.com\\/(?:${orgs.map(escapeRe).join("|")})\\/([a-z0-9-]+)`,
        "g",
      )
    : null;
const npmSdk = (scopes: string[]) =>
  scopes.length
    ? new RegExp(`@(?:${scopes.map(escapeRe).join("|")})\\/([a-z0-9-]+)`, "g")
    : null;
const PY_SDK = /\b([a-z][a-z0-9-]*-(?:sdk|events|client))\b/g;
const PULUMI_REF =
  /(?:pulumi_([a-z0-9_]+)_(?:project_name|stack_name)|([a-z0-9_]+)__internal_dns_hostname)/g;

interface Candidate {
  token: string;
  kind: EdgeKind;
  signal: string;
  index: number;
  confidence: Confidence;
}

const at = (m: RegExpMatchArray): number => m.index ?? 0;

function lineValueAt(content: string, index: number): string {
  const start = content.lastIndexOf("\n", index - 1) + 1;
  let end = content.indexOf("\n", index);
  if (end === -1) end = content.length;
  const line = content.slice(start, end);
  const sep = line.search(/[:=]/);
  if (sep === -1) return "";
  return line
    .slice(sep + 1)
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
}

function sdkEvidence(file: ScannedFile, index: number, token: string): string {
  const start = file.content.lastIndexOf("\n", index - 1) + 1;
  let end = file.content.indexOf("\n", index);
  if (end === -1) end = file.content.length;
  const line = file.content.slice(start, end);
  const versions = line.match(/\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?/g);
  const version = versions?.[versions.length - 1];
  return `${file.rel}:${lineNumberAt(file.content, index)}  ${token}${version ? ` ${version}` : ""}`;
}

function isDirectGoRequire(content: string, index: number): boolean {
  const start = content.lastIndexOf("\n", index - 1) + 1;
  let end = content.indexOf("\n", index);
  if (end === -1) end = content.length;
  const line = content.slice(start, end);
  if (/\/\/\s*indirect\b/.test(line)) return false;
  const head = line.trimStart();
  return (
    !head.startsWith("replace") &&
    !head.startsWith("exclude") &&
    !line.includes("=>")
  );
}

function pushEdge(
  out: DerivedEdge[],
  repo: ScannedRepo,
  alias: AliasResolver,
  file: ScannedFile,
  c: Candidate,
): void {
  const to = alias.resolve(c.token);
  if (!to || to === repo.repoName || to === alias.infraRepo) return;
  if (isCommentedLine(file.content, c.index)) return;
  out.push({
    from: repo.repoName,
    to,
    kind: c.kind,
    blocking: "soft",
    signal: c.signal,
    evidence:
      c.signal === "http:sdk-import"
        ? sdkEvidence(file, c.index, c.token)
        : evidenceAt(file, c.index),
    confidence: c.confidence,
  });
}

function scanFile(
  out: DerivedEdge[],
  repo: ScannedRepo,
  alias: AliasResolver,
  file: ScannedFile,
): void {
  const add = (c: Candidate) => pushEdge(out, repo, alias, file, c);

  if (SDK_FILES.test(file.rel)) {
    const NPM_SDK = npmSdk(alias.npmScopes);
    const GO_SDK = goSdk(alias.sdkOrgs);
    if (NPM_SDK)
      for (const m of file.content.matchAll(NPM_SDK))
        add({
          token: m[1],
          kind: "http",
          signal: "http:sdk-import",
          index: at(m),
          confidence: "high",
        });
    if (GO_SDK)
      for (const m of file.content.matchAll(GO_SDK)) {
        if (
          file.rel.endsWith("go.mod") &&
          !isDirectGoRequire(file.content, at(m))
        )
          continue;
        add({
          token: m[1],
          kind: "http",
          signal: "http:sdk-import",
          index: at(m),
          confidence: "high",
        });
      }
    if (file.rel.endsWith("pyproject.toml"))
      for (const m of file.content.matchAll(PY_SDK))
        add({
          token: m[1],
          kind: "http",
          signal: "http:sdk-import",
          index: at(m),
          confidence: "high",
        });
  }

  if (ENV_FILES.test(file.rel)) {
    const bestByKey = new Map<string, RegExpMatchArray>();
    for (const m of file.content.matchAll(URL_KEY)) {
      if (isCommentedLine(file.content, at(m))) continue;
      const cur = bestByKey.get(m[0]);
      if (!cur) {
        bestByKey.set(m[0], m);
      } else if (
        lineValueAt(file.content, at(cur)) === "" &&
        lineValueAt(file.content, at(m)) !== ""
      ) {
        bestByKey.set(m[0], m);
      }
    }
    for (const m of bestByKey.values()) {
      const kind: EdgeKind = m[2].includes("JWKS") ? "jwks" : "http";
      add({
        token: m[1],
        kind,
        signal: "http:env-url",
        index: at(m),
        confidence: "high",
      });
    }
    for (const m of file.content.matchAll(URL_VALUE)) {
      const host = m[1].split(/[.:]/)[0];
      add({
        token: host,
        kind: "http",
        signal: "http:env-url",
        index: at(m),
        confidence: "medium",
      });
    }
  }

  if (IAC_FILE.test(file.rel)) {
    for (const m of file.content.matchAll(PULUMI_REF))
      add({
        token: m[1] ?? m[2],
        kind: "http",
        signal: "http:iac-stack-ref",
        index: at(m),
        confidence: "medium",
      });
  }
}

export function deriveHttpEdges(
  repo: ScannedRepo,
  alias: AliasResolver,
): DerivedEdge[] {
  const out: DerivedEdge[] = [];
  for (const file of repo.files) scanFile(out, repo, alias, file);
  return out;
}
