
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

export function localizePage(html: string, lang: UiLanguage): string {
  const src = catalogPath(lang);
  const shell = '<script src="/page-frame/ui/shell.js"></script>';
  if (!src || !html.includes(shell)) return html;
  return html
    .replace(/<html lang="[^"]*"/, () => `<html lang="${lang}"`)
    .replace(shell, () => `<script src="${src}"></script>${shell}`);
}
