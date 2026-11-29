import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { getDistRoot } from "./paths.js";
import { product } from "./product.js";

export interface BrandConfig {
  name: string;
  tagline: string;
  banner?: string[];
  theme?: string;
}

export function defaultBrand(): BrandConfig {
  return { name: product().title, tagline: "Local dev and E2E harness" };
}

let cached: BrandConfig | null = null;

export function readBrand(root: string = getDistRoot()): BrandConfig {
  if (cached) return cached;
  const fallback = defaultBrand();
  let raw: Partial<BrandConfig> = {};
  try {
    const parsed = yaml.parse(
      fs.readFileSync(path.join(root, product().configFile), "utf-8"),
    ) as { brand?: Partial<BrandConfig> } | null;
    raw = parsed?.brand ?? {};
  } catch {
    /* empty */
  }
  cached = {
    name: raw.name?.trim() || fallback.name,
    tagline: raw.tagline?.trim() || fallback.tagline,
    banner: Array.isArray(raw.banner) ? raw.banner.map(String) : undefined,
    ...(typeof raw.theme === "string" && raw.theme.trim()
      ? { theme: raw.theme.trim() }
      : {}),
  };
  return cached;
}

export function brandSlug(brand: BrandConfig = readBrand()): string {
  const s = brand.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || product().name;
}

export function resetBrandCache(): void {
  cached = null;
}

export function brandHtmlTitle(html: string, brand: BrandConfig): string {
  const title = product().title;
  if (brand.name === title) return html;
  return html.replace(
    /<title>([^<]*)<\/title>/i,
    (_m, t: string) =>
      `<title>${t.split(title).join(escapeHtml(brand.name))}</title>`,
  );
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}
