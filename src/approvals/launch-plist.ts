export type PlistValue =
  | string
  | number
  | boolean
  | PlistValue[]
  | { [key: string]: PlistValue };

const MAX_BYTES = 64 * 1024;
const MAX_DEPTH = 8;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const UNSHOWABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export class PlistRefused extends Error {}

const refuse = (why: string): never => {
  throw new PlistRefused(why);
};

export function parsePlist(source: string): { [key: string]: PlistValue } {
  if (Buffer.byteLength(source) > MAX_BYTES) refuse("it is too long");
  let at = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const take = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = at;
    const m = re.exec(source);
    if (m) at = re.lastIndex;
    return m;
  };
  const skip = () => {
    for (;;) {
      take(/\s*/y);
      if (!source.startsWith("<!--", at)) return;
      const end = source.indexOf("-->", at + 4);
      if (end < 0) refuse("a comment never ends");
      at = end + 3;
    }
  };
  const text = (tag: string): string => {
    const raw = take(/[^<]*/y)![0];
    if (!take(new RegExp(`</${tag}>`, "y")))
      refuse(`<${tag}> holds markup or never ends`);
    const out = raw.replace(/&([^;&]*;)?/g, (whole, name?: string) => {
      const known = name && ENTITIES[name.slice(0, -1)];
      return known || refuse(`it has the entity ${whole.slice(0, 12)}`);
    });
    return out;
  };
  const shown = (s: string) =>
    UNSHOWABLE.test(s) ? refuse("it has a control character") : s;
  const value = (depth: number): PlistValue => {
    if (depth > MAX_DEPTH) refuse("it nests too deep");
    skip();
    const empty = take(/<(true|false|string|array|dict)\s*\/>/y)?.[1];
    if (empty === "true" || empty === "false") return empty === "true";
    if (empty === "string") return "";
    if (empty === "array") return [];
    if (empty === "dict") return {};
    const tag = take(/<(dict|array|string|integer|real|data|date)>/y)?.[1];
    if (!tag) return refuse("it is not a plain XML plist");
    if (tag === "string") return shown(text(tag));
    if (tag === "integer") {
      const n = text(tag).trim();
      return /^-?\d{1,12}$/.test(n) ? Number(n) : refuse("a bad integer");
    }
    if (tag === "real" || tag === "data" || tag === "date") return text(tag);
    if (tag === "array") {
      const items: PlistValue[] = [];
      for (skip(); !take(/<\/array>/y); skip()) items.push(value(depth + 1));
      return items;
    }
    const map = new Map<string, PlistValue>();
    for (skip(); !take(/<\/dict>/y); skip()) {
      if (!take(/<key>/y)) refuse("a dict has no key where one is due");
      const key = shown(text("key"));
      if (map.has(key)) refuse(`the key ${key.slice(0, 40)} is there twice`);
      map.set(key, value(depth + 1));
    }
    return Object.fromEntries(map);
  };
  take(/<\?xml(\s+version="1\.0")?(\s+encoding="(UTF-8|utf-8)")?\s*\?>/y);
  skip();
  take(/<!DOCTYPE plist[^<>[\]]*>/y);
  skip();
  if (!take(/<plist(\s+version="1\.0")?>/y)) refuse("it is not an XML plist");
  const root = value(0);
  skip();
  if (!take(/<\/plist>/y)) refuse("it has more than one value");
  skip();
  if (at !== source.length) refuse("something follows </plist>");
  if (typeof root !== "object" || Array.isArray(root))
    refuse("its root is not a dict");
  return root as { [key: string]: PlistValue };
}

const MAX_SHOWN = 500;
const OTHER_TRIGGERS = [
  "WatchPaths",
  "QueueDirectories",
  "StartOnMount",
  "Sockets",
  "MachServices",
  "LaunchEvents",
];

export interface LaunchPlist {
  label: PlistValue | undefined;
  command: string;
  folder?: string;
  env: string[];
  every?: number;
  atLogin: boolean;
  kept: boolean;
  calendar: boolean;
  other: string[];
}

export function launchPlist(source: string): LaunchPlist {
  const p = parsePlist(source);
  const args = p.ProgramArguments ?? [];
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string"))
    refuse("ProgramArguments is not a list of strings");
  const list = args as string[];
  if (p.Program !== undefined && typeof p.Program !== "string")
    refuse("Program is not a string");
  const program = (p.Program as string | undefined) ?? list[0];
  if (!program) refuse("it names no program");
  const word = (w: string) => (/^[^\s"']+$/.test(w) ? w : JSON.stringify(w));
  const command = [program as string, ...list.slice(1)].map(word).join(" ");
  const folder =
    typeof p.WorkingDirectory === "string" ? p.WorkingDirectory : undefined;
  const vars = p.EnvironmentVariables;
  const env =
    vars && typeof vars === "object" && !Array.isArray(vars)
      ? Object.keys(vars)
      : [];
  const other = OTHER_TRIGGERS.filter((k) => p[k] !== undefined);
  if ([command, folder ?? "", env.join()].join("").length > MAX_SHOWN)
    refuse("what it starts is too long to show");
  return {
    label: p.Label,
    command,
    ...(folder ? { folder } : {}),
    env,
    ...(typeof p.StartInterval === "number" ? { every: p.StartInterval } : {}),
    atLogin: p.RunAtLoad === true,
    kept: p.KeepAlive !== undefined && p.KeepAlive !== false,
    calendar: p.StartCalendarInterval !== undefined,
    other,
  };
}
