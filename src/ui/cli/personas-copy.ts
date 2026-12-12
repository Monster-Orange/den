import type { AgentsResolved } from "../../agents/agent-ops.js";
import { listPersonas } from "../../agents/personas-cli.js";
import { KEPT_LABEL } from "../../shared/agents/personas.js";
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
  const dry = args.length === 1 && args[0] === "--dry-run";
  if (args.length && !dry) {
    out(`Usage: ${product().cli} agents personas copy-to-hub [--dry-run]`);
    return 2;
  }
  const r = dry
    ? await api("GET", "/api/hub/personas/copy-all")
    : await api("POST", "/api/approvals", {
        action: "persona_copy_all",
        args: {},
      });
  const d = r.data;
  if (r.status !== 200 && r.status !== 202) {
    out(`✗ ${String(d.code ?? r.status)}: ${String(d.error ?? "")}`.trim());
    return 1;
  }
  if (dry) {
    for (const i of d.items as { id: string; action: string; name: string }[])
      out(`${i.id}\t${i.action}\t${i.name}`);
    return 0;
  }
  const plan = String((d.params as { plan?: string } | undefined)?.plan ?? "");
  for (const one of plan.split(" ").filter(Boolean))
    out(one.replace(":", "\t"));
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
      x.origin === "kept" ? KEPT_LABEL : x.origin,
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
