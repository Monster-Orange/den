import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawn, spawnSync } from "child_process";
import * as path from "path";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { readAnswer, writeAnswerJs } from "./helpers/child-answer.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";

let s: AgentsPageServer;

beforeAll(async () => {
  s = await startAgentsPageServer();
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

const person = () => ({
  ...denAuth(s.stateDir),
  "content-type": "application/json",
});

async function post(p: string, body?: unknown): Promise<number> {
  const r = await asPerson(s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method: "POST",
      headers: person(),
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return r.status;
}

const CALL = (tok: string) =>
  `fetch(${JSON.stringify(s.base + "/api/agents/self/attention")},{method:"POST",headers:{authorization:"Bearer "+${JSON.stringify(tok)},"content-type":"application/json"},body:JSON.stringify({event:"finished"})}).then(async r=>{const b=await r.json().catch(()=>({}));return r.status+" "+(b.code||"")})`;

async function fromRoot(tok: string): Promise<number> {
  const r = await fetch(`${s.base}/api/agents/self/attention`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tok}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ event: "finished" }),
  });
  return r.status;
}

function fromNewTree(tok: string): string {
  const child = `${CALL(tok)}.then(x=>console.log(x))`;
  const helper = `const c=require("child_process").spawnSync(process.execPath,["-e",${JSON.stringify(child)}],{encoding:"utf8"});process.stdout.write(c.stdout)`;
  const r = spawnSync(process.execPath, ["-e", helper], {
    encoding: "utf8",
    timeout: 20_000,
  });
  return r.stdout.trim();
}

async function fromOrphan(tok: string): Promise<string> {
  const out = path.join(s.tmp, `orphan-${Date.now()}.txt`);
  const write = writeAnswerJs(out, `x`);
  const grandchild = `const p0=Number(process.argv[1]);const go=()=>${CALL(tok)}.then(x=>{${write}});const w=()=>process.ppid!==p0?go():setTimeout(w,50);w()`;
  const parent = `require("child_process").spawn(process.execPath,["-e",${JSON.stringify(grandchild)},String(process.pid)],{detached:true,stdio:"ignore"}).unref();`;
  const p = spawn(process.execPath, ["-e", parent], { stdio: "ignore" });
  await new Promise((r) => p.on("exit", r));
  return readAnswer(out, 20_000, "the orphan");
}

const settle = () => new Promise((r) => setTimeout(r, 200));

describe("issue 1131: an agent's calls after its process tree changes", () => {
  let first = "";
  let second = "";

  it("restarted by Den: placed on its first call, with its new token", async () => {
    expect(
      await post("/api/workspaces/north/agents", { persona: "planner" }),
    ).toBe(200);
    first = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
    expect(first).toBeTruthy();
    expect(await fromRoot(first)).toBe(200);

    const stopping = post("/api/workspaces/north/agents/planner/stop");
    await settle();
    s.made.at(-1)!.exit(143);
    expect([200, 202]).toContain(await stopping);
    await settle();
    expect(await post("/api/workspaces/north/agents/planner/resume")).toBe(200);
    second = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(await fromRoot(second)).toBe(200);
  }, 60_000);

  it("the token from before the restart is good no more", async () => {
    expect(await fromRoot(first)).not.toBe(200);
  }, 30_000);

  it("a new tree under the same agent (a fresh helper and its child): placed", () => {
    expect(fromNewTree(second)).toBe("200");
  }, 30_000);

  it("a process outside the agent's tree, with the same token: still refused", async () => {
    expect(await fromOrphan(second)).toBe("403 agent_token_elsewhere");
  }, 40_000);
});
