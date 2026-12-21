import { readDenConfig, readUserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";
import type { HubStatus } from "./hub.js";
import { defaultHubUrl, type DefaultHubUrl } from "./hub-url.js";
import { shippedRows } from "./hub-shipped-record.js";

interface WarnRow {
  id: string;
  status: "warn";
  detail: string;
}

export function readDefaultHubUrl(): DefaultHubUrl {
  return defaultHubUrl(readDenConfig(), readUserConfig());
}

export function hubUrlArg(v: unknown, fallback?: () => string): string {
  return (
    (typeof v === "string" && v.trim()) ||
    (fallback?.() ?? readDefaultHubUrl().url)
  );
}

export function withDefaultUrl<T extends object>(
  st: T,
): T & { defaultUrl?: string } {
  return "url" in st && st.url
    ? st
    : { ...st, defaultUrl: readDefaultHubUrl().url };
}

export function hubDefaultUrlRows(d: DefaultHubUrl): {
  lines: string[];
  checks: WarnRow[];
} {
  if (d.ignored === undefined) return { lines: [], checks: [] };
  const detail = `hub.default_url is ignored, not an https URL: ${d.ignored}. Using ${d.url}`;
  return {
    lines: [`  hub default  ⚠  ${detail}`],
    checks: [{ id: "hub:default-url", status: "warn", detail }],
  };
}

export function hubOldUrlRows(staleUrl: unknown): {
  lines: string[];
  checks: WarnRow[];
} {
  if (!staleUrl) return { lines: [], checks: [] };
  const detail = `${product().configFile}: hub.url is read only as a fallback. Rename it to hub.default_url`;
  return {
    lines: [`  hub old url  ⚠  ${detail}`],
    checks: [{ id: "hub:old-url", status: "warn", detail }],
  };
}

export async function hubAddressRows(
  st: HubStatus,
): Promise<{ lines: string[]; checks: WarnRow[] }> {
  const bad = hubDefaultUrlRows(readDefaultHubUrl());
  const old = hubOldUrlRows(readDenConfig().hub?.stale_url);
  const base = {
    lines: [...bad.lines, ...old.lines],
    checks: [...bad.checks, ...old.checks],
  };
  if (!st.configured || !st.connected) return base;
  const shipped = shippedRows(getStateDir(), readDenConfig(), st.url);
  const own = {
    lines: [...base.lines, ...shipped.lines],
    checks: [...base.checks, ...shipped.checks],
  };
  const [{ readDenUrlTell, denUrlTellRow }, { readWebUrl }] = await Promise.all(
    [import("./hub-den-url.js"), import("../edge/web-url.js")],
  );
  const row = denUrlTellRow(
    readDenUrlTell(getStateDir()),
    readWebUrl()?.url,
    st.url,
  );
  if (!row) return own;
  return {
    lines: [...own.lines, `  hub address  ⚠  ${row.detail}`],
    checks: [
      ...own.checks,
      { id: "hub:den-url", status: "warn", detail: row.detail },
    ],
  };
}
