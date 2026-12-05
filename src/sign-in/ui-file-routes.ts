import { KIT_SHELL_SCRIPT, UI_MODULES } from "../page-kit/ui-assets.js";

export const UI_FILE_ROUTES = [...UI_MODULES, KIT_SHELL_SCRIPT].map((path) => ({
  methods: ["GET", "HEAD"] as const,
  path,
  cls: "readonly" as const,
}));
