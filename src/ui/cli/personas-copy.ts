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
