import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  parsePersona,
  resolvePackDirs,
  type Persona,
} from "../shared/agents/personas.js";
import { localPersonasDir } from "../shared/agents/persona-store.js";
import { followsToHub } from "../shared/agents/hub-personas.js";
import { listRecords, writeRecord } from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import type { AgentsResolved } from "./agent-ops.js";
import { SHIPPED_STARTER_HASHES } from "./shipped-starter-hashes.js";
import { projectPersonaDirs } from "./personas-cli.js";

export interface Rescue {
  ok: boolean;
  held: ReadonlySet<string>;
}

interface Found {
  file: string;
  text: string;
  persona: Persona | null;
}

const FRONT = /^(---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/;
const ID_LINE = /^id[ \t]*:.*?(?=\r?$)/m;

const lf = (text: string) => text.replace(/\r\n/g, "\n");

export const shippedText = (text: string) =>
  SHIPPED_STARTER_HASHES.has(
    createHash("sha256").update(lf(text)).digest("hex"),
  );

const withoutId = (text: string) =>
  lf(text).replace(
    FRONT,
    (_, open: string, head: string, close: string) =>
      open +
      head
        .split("\n")
        .filter((l) => !ID_LINE.test(l))
        .join("\n") +
      close,
  );

function withId(text: string, id: string): string {
  return text.replace(FRONT, (_, open: string, head: string, close: string) => {
    const eol = open.endsWith("\r\n") ? "\r\n" : "\n";
    return ID_LINE.test(head)
      ? open + head.replace(ID_LINE, `id: ${id}`) + close
      : `${open}id: ${id}${eol}${head}${close}`;
  });
}

function personaFiles(dir: string, unreadable?: string[]): Found[] {
  const agents = path.join(dir, "agents");
  const from = fs.statSync(agents, { throwIfNoEntry: false })?.isDirectory()
    ? agents
    : dir;
  if (!fs.statSync(from, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs
    .readdirSync(from)
    .sort()
    .filter((n) => n.endsWith(".md"))
    .map((n) => path.join(from, n))
    .filter((file) => fs.statSync(file).isFile())
    .flatMap((file) => {
      let text: string;
      try {
        text = fs.readFileSync(file, "utf-8");
      } catch (e) {
        if (!unreadable) throw e;
        unreadable.push(file);
        return [];
      }
      try {
        return [{ file, text, persona: parsePersona(text, file) }];
      } catch {
        return [{ file, text, persona: null }];
      }
    });
}

function otherDirs(d: AgentsResolved): string[] {
  let packs: string[] = [];
  try {
    packs = d.agentsConfig().personaPacks.flatMap((p) => {
      try {
        return resolvePackDirs([p], d.distRoot());
      } catch {
        return [];
      }
    });
  } catch {
    packs = [];
  }
  return [
    ...packs,
    ...d.workspaceNames().flatMap((ws) => projectPersonaDirs(d, ws)),
  ];
}

const sameIdOrVariant = (kept: string, id: string) =>
  kept === id ||
  (/-\d+$/.test(kept) && kept.replace(/-\d+$/, "") === id.slice(0, 60));

function freeId(id: string, taken: ReadonlySet<string>, dir: string): string {
  const free = (x: string) =>
    !taken.has(x) && !fs.existsSync(path.join(dir, `${x}.md`));
  if (free(id)) return id;
  let n = 2;
  while (!free(`${id.slice(0, 60)}-${n}`)) n++;
  return `${id.slice(0, 60)}-${n}`;
}

function pointAgents(
  stateDir: string,
  moved: ReadonlyMap<string, { id: string; file: string }>,
): void {
  for (const rec of listRecords(stateDir)) {
    const to = moved.get(rec.persona);
    if (!to || rec.endedAt || isServerScope(rec.workspace)) continue;
    if (!followsToHub(rec.personaOrigin)) continue;
    writeRecord(stateDir, {
      ...rec,
      persona: to.id,
      personaOrigin: "local",
      ...(rec.personaHash
        ? {
            personaHash: createHash("sha256")
              .update(fs.readFileSync(to.file))
              .digest("hex"),
          }
        : {}),
    });
  }
}

export function rescueCameWithDen(d: AgentsResolved): Rescue {
  const stateDir = d.stateDir();
  const held = new Set<string>();
  try {
    const unreadable: string[] = [];
    const changed = personaFiles(
      path.join(stateDir, "came-with-den"),
      unreadable,
    ).filter((f) => !shippedText(f.text));
    for (const f of changed) if (f.persona) held.add(f.persona.id);
    for (const file of unreadable) {
      held.add(path.basename(file, ".md"));
      process.stderr.write(`came_with_den_unreadable file=${file}\n`);
    }
    if (unreadable.length) return { ok: false, held };
    if (!changed.length) return { ok: true, held: new Set() };
    const own = localPersonasDir(stateDir);
    const mine = personaFiles(own);
    const taken = new Set(
      [...mine, ...otherDirs(d).flatMap((dir) => personaFiles(dir))].flatMap(
        (f) => (f.persona ? [f.persona.id] : []),
      ),
    );
    const moved = new Map<string, { id: string; file: string }>();
    for (const f of changed) {
      const id = f.persona?.id;
      if (!id) {
        process.stderr.write(`came_with_den_left_aside file=${f.file}\n`);
        continue;
      }
      let kept = mine.find(
        (m) =>
          m.persona &&
          sameIdOrVariant(m.persona.id, id) &&
          withoutId(m.text) === withoutId(f.text),
      );
      if (!kept) {
        fs.mkdirSync(own, { recursive: true, mode: 0o700 });
        const next = freeId(id, taken, own);
        const text = next === id ? f.text : withId(f.text, next);
        const file = path.join(own, `${next}.md`);
        const persona = parsePersona(text, file);
        if (persona?.id !== next) throw new Error(`${f.file}: id not set`);
        writeFileAtomic(file, text, { mode: 0o600, exclusive: true });
        kept = { file, text, persona };
        mine.push(kept);
        taken.add(next);
      }
      moved.set(id, { id: kept.persona!.id, file: kept.file });
      process.stderr.write(
        `came_with_den_kept id=${kept.persona!.id} file=${kept.file}\n`,
      );
    }
    pointAgents(stateDir, moved);
    return { ok: true, held: new Set() };
  } catch (e) {
    process.stderr.write(`came_with_den_not_kept: ${(e as Error).message}\n`);
    return { ok: false, held };
  }
}
