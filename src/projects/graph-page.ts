
const SHELL = '<div id="den-shell" data-page="local-dev"';
const TITLE = "· Projects</title>";

export function graphPageHtml(localDev: string): string {
  if (!localDev.includes(SHELL) || !localDev.includes(TITLE))
    throw new Error("local-dev.html: the Graph page's markers are missing");
  return localDev
    .replace(SHELL, '<div id="den-shell" data-page="graph"')
    .replace(TITLE, "· Graph</title>");
}
