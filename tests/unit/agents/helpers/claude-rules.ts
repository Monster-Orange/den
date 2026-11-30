
export function ruleMatches(rule: string, cmd: string): boolean {
  const m = /^Bash\((.*)\)$/s.exec(rule);
  if (!m) return false;
  const body = m[1];
  if (body.endsWith(":*")) {
    const prefix = body.slice(0, -2);
    return cmd.startsWith(prefix + " ");
  }
  const re = new RegExp(
    "^" +
      body
        .split("*")
        .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join("[\\s\\S]*") +
      "$",
  );
  return re.test(cmd);
}

export function denied(rules: string[], command: string): boolean {
  return command
    .split(/&&|\|\||;|\|/)
    .map((c) => c.trim())
    .filter(Boolean)
    .some((c) => rules.some((r) => ruleMatches(r, c)));
}

export function readDenied(rules: string[], file: string): boolean {
  return rules
    .filter((r) => r.startsWith("Read(/"))
    .map((r) => r.slice("Read(/".length, -1))
    .some((g) => {
      const under = g.endsWith("/**");
      const re = new RegExp(
        "^" +
          (under ? g.slice(0, -3) : g)
            .split("*")
            .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*") +
          (under ? "/.+" : "") +
          "$",
      );
      return re.test(file);
    });
}
