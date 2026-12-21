import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

import { product } from "../shared/product.js";
export interface OrgConfig {
  id?: string;
  title?: string;
}

export interface Org {
  id: string;
  title: string;
}

export function resolveOrg(
  parsed: { org?: OrgConfig; edge?: { org?: string } } | null | undefined,
): Org | undefined {
  const id = parsed?.org?.id?.trim() || parsed?.edge?.org?.trim();
  if (!id) return undefined;
  return { id, title: parsed?.org?.title?.trim() || id };
}

function readParsed(root: string): unknown {
  return yaml.parse(
    fs.readFileSync(path.join(root, product().configFile), "utf-8"),
  );
}

export function readOrg(root: string = getDistRoot()): Org | undefined {
  try {
    return resolveOrg(readParsed(root) as Parameters<typeof resolveOrg>[0]);
  } catch {
    return undefined;
  }
}

const hubCompanyFile = () => path.join(getStateDir(), "hub-company.json");

export function readHubCompanyName(): string | undefined {
  try {
    const v = JSON.parse(fs.readFileSync(hubCompanyFile(), "utf-8")) as {
      name?: unknown;
    };
    return typeof v.name === "string" && v.name.trim()
      ? v.name.trim().slice(0, 200)
      : undefined;
  } catch {
    return undefined;
  }
}

export function keepHubCompanyName(name: string | undefined): void {
  try {
    const file = hubCompanyFile();
    if (!name?.trim()) return fs.rmSync(file, { force: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, `${JSON.stringify({ name })}\n`, { mode: 0o600 });
  } catch {
    return;
  }
}

export function readShownOrg(root: string = getDistRoot()): Org | undefined {
  const org = readOrg(root);
  const name = readHubCompanyName();
  return org && name ? { ...org, title: name } : org;
}

export type OrgTitleSource = "hub" | "org.title" | "orgs" | "id";

export interface OrgView extends Org {
  title_source: OrgTitleSource;
}

export function resolveOrgView(
  parsed:
    | {
        org?: OrgConfig;
        edge?: { org?: string };
        github_org?: string;
        orgs?: Record<string, { label?: string } | null | undefined>;
      }
    | null
    | undefined,
  hubName?: string,
): OrgView | undefined {
  const org = resolveOrg(parsed);
  if (!org) return undefined;
  if (hubName) return { ...org, title: hubName, title_source: "hub" };
  if (parsed?.org?.title?.trim()) return { ...org, title_source: "org.title" };
  const gh =
    typeof parsed?.github_org === "string" ? parsed.github_org.trim() : "";
  const label = gh ? parsed?.orgs?.[gh]?.label : undefined;
  if (typeof label === "string" && label.trim())
    return { ...org, title: label.trim(), title_source: "orgs" };
  return { ...org, title_source: "id" };
}

export function readLocalOrgView(
  root: string = getDistRoot(),
): OrgView | undefined {
  try {
    return resolveOrgView(
      readParsed(root) as Parameters<typeof resolveOrgView>[0],
    );
  } catch {
    return undefined;
  }
}

export function readOrgView(root: string = getDistRoot()): OrgView | undefined {
  const local = readLocalOrgView(root);
  const name = readHubCompanyName();
  return local && name ? { ...local, title: name, title_source: "hub" } : local;
}
