import { createDenQuery } from "./den-query.js";

declare global {
  interface Window {
    denQuery?: ReturnType<typeof createDenQuery>;
  }
}

export const denQuery = (window.denQuery ??= createDenQuery());
