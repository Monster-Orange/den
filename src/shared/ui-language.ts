
export const UI_LANGUAGES = ["en", "ja", "es"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];
export const DEFAULT_UI_LANGUAGE: UiLanguage = "en";

export function isUiLanguage(v: unknown): v is UiLanguage {
  return (
    typeof v === "string" && (UI_LANGUAGES as readonly string[]).includes(v)
  );
}

export function uiLanguage(stored: unknown): UiLanguage {
  return isUiLanguage(stored) ? stored : DEFAULT_UI_LANGUAGE;
}

export function catalogPath(lang: UiLanguage): string | null {
  return lang === DEFAULT_UI_LANGUAGE ? null : `/i18n/${lang}.js`;
}

export const EN_CATALOG_PART = "/i18n/en.js";

export function localizePage(html: string, lang: UiLanguage): string {
  const src = catalogPath(lang);
  const shell = '<script src="/page-frame/ui/shell.js"></script>';
  if (!html.includes(shell)) return html;
  const scripts = [src, EN_CATALOG_PART]
    .filter((s): s is string => !!s)
    .map((s) => `<script src="${s}"></script>`)
    .join("");
  const page = src
    ? html.replace(/<html lang="[^"]*"/, () => `<html lang="${lang}"`)
    : html;
  return page.replace(shell, () => `${scripts}${shell}`);
}
