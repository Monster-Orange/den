import type { AgentsResolved } from "../../agents/agent-ops.js";
import { listPersonas } from "../../agents/personas-cli.js";
import {
  columns,
  noExtra,
  parseArgs,
} from "../../sessions/sessions-command.js";
import { DEFAULT_RUNTIME_ID } from "../../shared/agents/runtimes.js";
import { product } from "../../shared/product.js";
import { httpApi, type ConfigApi } from "./config-command.js";

export async function copyPersonasToHub(
  args: string[],
  out: (s: string) => void,
  api: ConfigApi = httpApi,
): Promise<number> {
  const flags = new Set(args);
  const dry = flags.delete("--dry-run");
  const json = flags.delete("--json");
  if (flags.size) {
    out(
      `Usage: ${product().cli} agents personas copy-to-hub [--dry-run] [--json]`,
    );
    return 2;
  }
  const r = dry
    ? await api("GET", "/api/hub/personas/copy-all")
    : await api("POST", "/api/approvals", {
        action: "persona_copy_all",
        args: {},
      });
  const d = r.data;
  const print = (v: unknown) => out(JSON.stringify(v, null, 2));
  if (r.status !== 200 && r.status !== 202) {
    const code = String(d.code ?? r.status);
    if (json) print({ ok: false, code });
    else out(`✗ ${code}: ${String(d.error ?? "")}`.trim());
    return 1;
  }
  if (dry) {
    const items = d.items as { id: string; action: string; name: string }[];
    if (json) print({ ok: true, items });
    else for (const i of items) out(`${i.id}\t${i.action}\t${i.name}`);
    return 0;
  }
  const plan = String((d.params as { plan?: string } | undefined)?.plan ?? "")
    .split(" ")
    .filter(Boolean);
  if (json) {
    const items = plan.map((one) => {
      const at = one.lastIndexOf(":");
      return { id: one.slice(0, at), action: one.slice(at + 1) };
    });
    print({ ok: true, request: String(d.id), items });
    return 0;
  }
  for (const one of plan) out(one.replace(":", "\t"));
  out(`Waiting for the person's Allow in Den (request ${String(d.id)}).`);
  return 0;
}

export async function personasCommand(
  args: string[],
  d: AgentsResolved,
): Promise<number> {
  if (args[0] === "copy-to-hub") return copyPersonasToHub(args.slice(1), d.out);
  const where = "agents personas";
  const p = parseArgs(where, args, { "--json": false });
  noExtra(where, p);
  const all = listPersonas(d);
  if (p.flags["--json"]) {
    d.out(JSON.stringify(all, null, 2));
    return 0;
  }
  for (const l of columns([
    [
      "PERSONA",
      "SOURCE",
      "STANDING",
      "RUNTIME",
      "MODEL",
      "ROLE",
      "DESCRIPTION",
    ],
    ...all.map((x) => [
      x.id,
      x.origin,
      x.standing ? "yes" : "-",
      x.runtime ?? DEFAULT_RUNTIME_ID,
      x.model ?? "-",
      x.role ?? "-",
      x.description,
    ]),
  ]))
    d.out(l);
  return 0;
}
