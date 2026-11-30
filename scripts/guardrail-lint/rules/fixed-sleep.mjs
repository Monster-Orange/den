import { scan } from "./brittle-scan.mjs";

export const check = (src) => scan(src).sleeps.map((line) => ({ line, end: line }));
