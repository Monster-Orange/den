import { fileURLToPath } from "node:url";

export const FONTS_DIR = fileURLToPath(
  new URL("../src/fonts/", import.meta.url),
);
