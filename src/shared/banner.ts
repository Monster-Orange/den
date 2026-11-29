import { readBrand } from "./brand.js";

export const DEN_BANNER_LINES: string[] = (() => {
  const b = readBrand();
  if (b.banner?.length) return b.banner;
  return [`  ${b.name.toUpperCase().split("").join(" ")}`];
})();

export const DEN_SUBTITLE = `  ${readBrand().tagline}`;
export const DEN_DIVIDER = "  ──────────────────────────────────";
