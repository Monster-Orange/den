
const SAME_ORIGIN_ASSET =
  /(["'`])((?:\.{1,2})?\/(?!\/)[A-Za-z0-9_\-./]*\.(?:css|m?js))(?=\1)/g;

export function stampAssetUrls(text: string, version: string): string {
  const v = encodeURIComponent(version);
  return text.replace(
    SAME_ORIGIN_ASSET,
    (_m, q: string, url: string) => `${q}${url}?v=${v}`,
  );
}

export function isStampedFile(file: string): boolean {
  return /\.(?:html|css|m?js)$/.test(file);
}
