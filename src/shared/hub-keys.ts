export interface HubKeys {
  default_url?: unknown;
  stale_url?: unknown;
}

export function hubKeys(hub: unknown): HubKeys {
  const keys = hub as { default_url?: unknown; url?: unknown } | undefined;
  return { default_url: keys?.default_url ?? keys?.url, stale_url: keys?.url };
}
