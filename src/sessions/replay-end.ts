import { atInputPrompt, isClaudeRuntime } from "../agents/screen-dialog.js";
import { listRecords } from "../shared/agents/records.js";
import { WS_CLOSE, type acceptWebSocket } from "../shared/http/websocket.js";
import type { HostClient } from "./client.js";

export function claudePane(
  id: string,
  stateDir: () => string,
): { claude?: true } {
  try {
    const rec = listRecords(stateDir()).find((r) => r.session?.id === id);
    return rec && isClaudeRuntime(rec.runtime) ? { claude: true } : {};
  } catch {
    return {};
  }
}

async function promptNow(
  client: HostClient,
  id: string,
  stateDir: () => string,
): Promise<boolean> {
  try {
    const rec = listRecords(stateDir()).find((r) => r.session?.id === id);
    if (!rec) return false;
    const out = await client.scrollback(id, 64 * 1024);
    return atInputPrompt(out.toString("utf-8"), rec.runtime);
  } catch {
    return false;
  }
}

const isSync = (data: Buffer): boolean => {
  try {
    return JSON.parse(data.toString("utf-8"))?.type === "sync";
  } catch {
    return false;
  }
};

export function answerReplay(
  ready: Promise<unknown>,
  ws: ReturnType<typeof acceptWebSocket>,
  client: HostClient,
  id: string,
  stateDir: () => string,
): void {
  ws.on("message", (data: Buffer, binary: boolean) => {
    if (!binary && ws.open && isSync(data))
      ws.send(JSON.stringify({ type: "synced" }));
  });
  ready.then(
    async () => {
      const prompt = await promptNow(client, id, stateDir);
      if (ws.open) ws.send(JSON.stringify({ type: "caught-up", prompt }));
    },
    (e: Error) => {
      ws.send(JSON.stringify({ type: "error", error: e.message }));
      ws.close(WS_CLOSE.internal, "attach failed");
    },
  );
}
