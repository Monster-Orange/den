import { scan } from "./brittle-scan.mjs";

export const check = (src) => scan(src).positional.map((line) => ({ line, end: line }));
