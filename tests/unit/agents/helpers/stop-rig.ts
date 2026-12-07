import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../../src/ui/cli/agents-command.js";
import { rig, settle, type Rig } from "./rig.js";

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

export function turn(r: Rig, token: string, ended: boolean): void {
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${token}.jsonl`);
  fs.writeFileSync(
    file,
    [
      { type: "user", cwd: r.wsDir("north"), message: { content: "Go" } },
      {
        type: "assistant",
        message: {
          model: "opus",
          stop_reason: ended ? "end_turn" : "tool_use",
          content: [{ type: "text", text: "Working." }],
        },
      },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n") + "\n",
  );
  const t = new Date(Date.now() - 60_000);
  fs.utimesSync(file, t, t);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

export async function agents(n: number): Promise<{ r: Rig; ids: string[] }> {
  const r = await rig();
  r.config.maxConcurrent = 20;
  endOnTerm(r);
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `w${i}`;
    const code = await cmdAgents(
      ["start", "-w", "north", "--persona", "planner", "--name", id],
      r.deps,
    );
    if (code !== 0) throw new Error(`start ${id}: ${code} ${r.err.join("|")}`);
    await settle();
    ids.push(id);
  }
  return { r, ids };
}
