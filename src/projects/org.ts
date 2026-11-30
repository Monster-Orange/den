import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { getDistRoot } from "../shared/paths.js";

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

export type OrgTitleSource = "org.title" | "orgs" | "id";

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
): OrgView | undefined {
  const org = resolveOrg(parsed);
  if (!org) return undefined;
  if (parsed?.org?.title?.trim()) return { ...org, title_source: "org.title" };
  const gh =
    typeof parsed?.github_org === "string" ? parsed.github_org.trim() : "";
  const label = gh ? parsed?.orgs?.[gh]?.label : undefined;
  if (typeof label === "string" && label.trim())
    return { ...org, title: label.trim(), title_source: "orgs" };
  return { ...org, title_source: "id" };
}

export function readOrgView(root: string = getDistRoot()): OrgView | undefined {
  try {
    return resolveOrgView(
      readParsed(root) as Parameters<typeof resolveOrgView>[0],
    );
  } catch {
    return undefined;
  }
}
