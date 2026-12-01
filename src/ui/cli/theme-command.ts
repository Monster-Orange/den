import * as fs from "fs";
import * as path from "path";
import chalk from "chalk";
import { getDistRoot, getEngineRoot } from "../../shared/paths.js";
import { product } from "../../shared/product.js";
import { readBrand } from "../../shared/brand.js";
import { THEME_FILE } from "../../page-kit/theme/contract.js";
import { PLUGIN_ID, PLUGIN_ID_RULE } from "../../page-kit/plugins/manifest.js";
import {
  PLUGINS_DIR,
  hashFiles,
  parsePluginSource,
  pluginDirFor,
  type LockEntry,
  type PluginSource,
} from "../../page-kit/plugins/store.js";
import {
  runPluginCommand,
  type PluginDeps,
} from "../../page-kit/plugin-command.js";

export {
  LOCK_FILE,
  PLUGINS_DIR,
  installedThemeIds,
  readLock,
  refKind,
  type GitRunner,
  type LockEntry,
} from "../../page-kit/plugins/store.js";
export { validationSummary } from "../../page-kit/plugin-command.js";

export type ThemeSource = PluginSource;
export const parseThemeSource = parsePluginSource;
export const hashTheme = hashFiles;
export const themeDirFor = pluginDirFor;

export function themesIn(lock: Record<string, LockEntry>): LockEntry[] {
  return Object.values(lock).filter((e) => e.kinds?.includes("theme"));
}

export type ThemeDeps = PluginDeps;

export async function cmdTheme(
  args: string[],
  deps: ThemeDeps = {},
): Promise<number> {
  const log = deps.log ?? ((l: string) => console.log(l));
  const distRoot = deps.distRoot ?? getDistRoot();
  const [sub, ...rest] = args;
  const cli = product().cli;

  switch (sub) {
    case "validate":
    case "add":
    case "list":
    case "remove":
    case undefined:
      return runPluginCommand(args, "theme", deps);

    case "new": {
      const id = rest[0];
      if (!id || !PLUGIN_ID.test(id) || id === "den") {
        log(
          chalk.red(
            `Usage: ${cli} theme new <id>  (${PLUGIN_ID_RULE}; not "den")`,
          ),
        );
        return 1;
      }
      const dest = themeDirFor(distRoot, id);
      if (fs.existsSync(dest)) {
        log(
          chalk.red(`✗ ${PLUGINS_DIR}/${id}/ already exists; nothing changed`),
        );
        return 1;
      }
      const from = path.join(
        deps.engineRoot ?? getEngineRoot(),
        "themes",
        "den",
      );
      const denIcon = path.join(from, "favicon.ico");
      fs.cpSync(from, dest, {
        recursive: true,
        filter: (src) => src !== denIcon,
      });
      const file = path.join(dest, THEME_FILE);
      const m = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<
        string,
        unknown
      >;
      delete m.favicon;
      const name = id
        .split("-")
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(" ");
      Object.assign(m, { id, name, version: "0.1.0" });
      delete m.homepage;
      m.author = readBrand().name;
      fs.writeFileSync(file, `${JSON.stringify(m, null, 2)}\n`);
      log(
        `  ${id} → ${PLUGINS_DIR}/${id}/ (a copy of den: edit ${THEME_FILE} and mark.svg)`,
      );
      log(`  ${cli} theme validate checks it; commit it and your team has it.`);
      return 0;
    }

    default:
      log(
        `Usage: ${cli} theme [list] | validate [dir] | new <id> | add <repo>[/<subpath>]@<ref> | remove <id>`,
      );
      return 1;
  }
}
