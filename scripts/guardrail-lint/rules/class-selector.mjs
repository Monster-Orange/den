import { scan } from "./brittle-scan.mjs";

export const check = (src) => scan(src).classSelectors.map((line) => ({ line, end: line }));
