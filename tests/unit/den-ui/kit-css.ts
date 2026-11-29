
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

const norm = (s: string): string =>
  s.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();

export function propsOf(css: string, selector: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of bare(css).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!selector.test(m[1].trim())) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      if (!(d[1] in out)) out[d[1]] = d[2].trim();
  }
  return out;
}

export function resolve(value: string, vars: Record<string, string>): string {
  let v = value;
  for (let i = 0; i < 10; i++) {
    const next = v.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g,
      (_m, name: string, fb?: string) => vars[name] ?? (fb ?? "").trim(),
    );
    if (next === v) break;
    v = next;
  }
  return v;
}

export function declOf(css: string, sel: string, prop: string): string | null {
  for (const m of bare(css).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const sels = m[1].split(",").map(norm);
    if (!sels.includes(sel)) continue;
    const d = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+);`).exec(m[2]);
    if (d) return norm(d[1]);
  }
  return null;
}

export function rulesOf(
  css: string,
): { sels: string[]; decls: Record<string, string> }[] {
  const out: { sels: string[]; decls: Record<string, string> }[] = [];
  for (const m of bare(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Record<string, string> = {};
    for (const d of m[2].matchAll(/([\w-]+)\s*:\s*([^;]+);/g))
      decls[d[1]] = norm(d[2]);
    out.push({
      sels: m[1].split(",").map(norm).filter(Boolean),
      decls,
    });
  }
  return out;
}
