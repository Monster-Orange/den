export const FEATURES = ["verify", "releases"] as const;
export type Feature = (typeof FEATURES)[number];
export type Features = Record<Feature, boolean>;
export const FEATURE_OFF = "feature_off";

export const featureKey = (f: Feature): string => `features.${f}`;

export const featureOffText = (f: Feature): string =>
  `This is turned off. Set ${featureKey(f)}: true in the distribution config to turn it on.`;

const isMap = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

export function featuresOf(config: { features?: unknown }): Features {
  const raw = isMap(config.features) ? config.features : {};
  return { verify: raw.verify === true, releases: raw.releases === true };
}

export function featureProblems(config: {
  features?: unknown;
}): { key: string; got: string }[] {
  const raw = config.features;
  if (raw === undefined || raw === null) return [];
  if (!isMap(raw)) return [{ key: "features", got: JSON.stringify(raw) }];
  return FEATURES.filter(
    (f) => raw[f] !== undefined && typeof raw[f] !== "boolean",
  ).map((f) => ({ key: featureKey(f), got: JSON.stringify(raw[f]) }));
}

const PATHS: Record<Feature, RegExp> = {
  verify: /^(\/verify(\.html)?|\/tests|\/api\/verify(\/.*)?)$/,
  releases: /^(\/release(\.html)?|\/api\/release(\/.*)?)$/,
};

export function featureForPath(pathname: string): Feature | null {
  return FEATURES.find((f) => PATHS[f].test(pathname)) ?? null;
}
