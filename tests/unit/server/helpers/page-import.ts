export function pageImport(path: string): string {
  return `import((() => {
    const v = [...document.querySelectorAll("link[href], script[src]")]
      .map((e) => new URL(e.href || e.src, location.href).searchParams.get("v"))
      .find(Boolean);
    return v ? ${JSON.stringify(path)} + "?v=" + encodeURIComponent(v) : ${JSON.stringify(path)};
  })())`;
}
