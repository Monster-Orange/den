import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";

type Vars = Record<string, unknown>;

export function catalogOf(lang: string): Record<string, string> {
  const window: Record<string, unknown> = {};
  const ctx = vm.createContext({ window });
  vm.runInContext(
    fs.readFileSync(
      path.join(process.cwd(), `src/ui/server/public/i18n/${lang}.js`),
      "utf-8",
    ),
    ctx,
  );
  return (window.denMessages as Record<string, Record<string, string>>)[lang]!;
}

export function enCatalog(): Record<string, string> {
  return catalogOf("en");
}

export function installEnShell(): void {
  const en = enCatalog();
  const t = (key: string, vars?: Vars) => {
    const one = vars?.n === 1 && en[`${key}.one`] !== undefined;
    const s = en[one ? `${key}.one` : key] ?? key;
    return s.replace(/\{(\w+)\}/g, (m, k: string) =>
      vars?.[k] == null ? m : String(vars[k]),
    );
  };
  (globalThis as Record<string, unknown>).window = {
    denShell: { t, lang: () => "en" },
  };
}

export function langCatalog(lang: string): Record<string, string> {
  const window: Record<string, unknown> = {};
  vm.runInContext(
    fs.readFileSync(
      path.join(
        process.cwd(),
        "src",
        "ui",
        "server",
        "public",
        "i18n",
        `${lang}.js`,
      ),
      "utf-8",
    ),
    vm.createContext({ window }),
  );
  return (window.denMessages as Record<string, Record<string, string>>)[lang];
}

export function installShell(lang: string): void {
  const en = enCatalog();
  const own = lang === "en" ? en : langCatalog(lang);
  const rules = new Intl.PluralRules(lang);
  const look = (table: Record<string, string>, key: string, vars?: Vars) => {
    if (!(key in table)) return undefined;
    if (typeof vars?.n === "number") {
      const form = `${key}.${rules.select(vars.n)}`;
      if (form in table) return table[form];
    }
    return table[key];
  };
  const t = (key: string, vars?: Vars) =>
    String(look(own, key, vars) ?? look(en, key, vars) ?? key).replace(
      /\{(\w+)\}/g,
      (m, k: string) => (vars?.[k] == null ? m : String(vars[k])),
    );
  (globalThis as Record<string, unknown>).window = {
    denShell: { t, lang: () => lang },
  };
}

let cached: Record<string, string> | null = null;

export function enText(key: string): string {
  const v = (cached ??= enCatalog())[key];
  if (typeof v !== "string") throw new Error(`no English catalog key ${key}`);
  return v;
}

export function runCatalogs(
  ...files: string[]
): Record<string, Record<string, string>> {
  const window: { denMessages?: Record<string, Record<string, string>> } = {};
  const ctx = vm.createContext({
    window,
    document: {
      getElementById: () => null,
      documentElement: { lang: "en" },
      addEventListener: () => {},
    },
    Intl,
  });
  for (const f of files) {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/ui/server/public", f),
      "utf-8",
    );
    try {
      vm.runInContext(src, ctx);
    } catch {
      /* the shell needs a real page after its catalog */
    }
  }
  return window.denMessages ?? {};
}
