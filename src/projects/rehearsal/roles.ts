import * as fs from "node:fs";
import * as readline from "node:readline";

export interface Login {
  name: string;
  password: string;
}

const NAME = `("(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)`;
const OWNED = [
  new RegExp(`^ALTER .* OWNER TO ${NAME};`),
  new RegExp(`^ALTER DEFAULT PRIVILEGES FOR ROLE ${NAME}`),
  new RegExp(
    `^(?:GRANT|REVOKE) .* (?:TO|FROM) ${NAME}(?: WITH GRANT OPTION)?;`,
  ),
];

const bare = (n: string) =>
  n.startsWith('"') ? n.slice(1, -1).replace(/""/g, '"') : n;

export function rolesIn(line: string): string[] {
  return OWNED.flatMap((re) => {
    const found = re.exec(line)?.[1];
    return found ? [bare(found)] : [];
  });
}

export async function rolesOfDump(file: string): Promise<string[]> {
  const found = new Set<string>();
  const lines = readline.createInterface({
    input: fs.createReadStream(file),
    crlfDelay: Infinity,
  });
  for await (const line of lines) for (const r of rolesIn(line)) found.add(r);
  return [...found];
}

export function loginsOf(env: Record<string, string>): Login[] {
  const logins: Login[] = [];
  for (const [key, value] of Object.entries(env)) {
    if (/^postgres(ql)?(\+\w+)?:\/\//.test(value)) {
      try {
        const url = new URL(value);
        if (url.username && url.password)
          logins.push({
            name: decodeURIComponent(url.username),
            password: decodeURIComponent(url.password),
          });
      } catch {
        continue;
      }
    }
    const pair = /^(.*?)(USER|USERNAME)$/.exec(key);
    const password = pair ? env[`${pair[1]}PASSWORD`] : undefined;
    if (value && password) logins.push({ name: value, password });
  }
  return logins;
}

const ident = (n: string) => `"${n.replace(/"/g, '""')}"`;
const literal = (v: string) => `'${v.replace(/'/g, "''")}'`;

export const asRole = (role: string) => `SET ROLE ${ident(role)}`;

export function createRoles(
  names: string[],
  logins: Login[],
  superuser: string,
): string {
  const wanted = new Map<string, string | null>(names.map((n) => [n, null]));
  for (const l of logins) wanted.set(l.name, l.password);
  return [...wanted]
    .filter(([n]) => n !== superuser && n !== "PUBLIC" && !n.startsWith("pg_"))
    .map(
      ([n, password]) =>
        `CREATE ROLE ${ident(n)}${password === null ? "" : ` LOGIN PASSWORD ${literal(password)}`};\n`,
    )
    .join("");
}
