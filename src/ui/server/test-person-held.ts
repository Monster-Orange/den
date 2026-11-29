import * as path from "path";
import {
  identityAnswer,
  identityKey,
  newChallenge,
} from "../../shared/den-identity.js";
import { line, reviewLines } from "../../shared/review-lines.js";
import {
  mintSetupGrant,
  type Announced,
} from "../../shared/test-install-grant.js";
import { personToken } from "../../shared/web/web-secret.js";
import type { HeldAction, HeldCheck } from "./approval-routes.js";

export const TEST_PERSON_SETUP_PATH = "held write test_person_setup";

export interface TestPersonSetupDeps {
  ownId: string;
  home: string;
  list: () => Announced[];
  alive: (pid: number) => boolean;
  probe: (a: Announced) => Promise<boolean>;
  waiting: (a: Announced) => Promise<boolean>;
  readSecret: (stateDir: string) => Buffer | null;
  ttlSeconds: () => number;
  post: (
    port: number,
    bearer: string,
    body: string,
  ) => Promise<{ status: number; json: Record<string, unknown> }>;
  audit: (row: {
    verb: string;
    detail: string;
    outcome?: "refused";
    reason?: string;
  }) => void;
}

const ID_RE = /^[0-9a-f]{16}$/;

export function shortPath(p: string, home: string): string {
  const rel = path.relative(home, p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? `~/${rel}` : p;
}

export async function listWaitingInstalls(
  d: Pick<TestPersonSetupDeps, "home" | "list" | "probe" | "waiting">,
): Promise<{ id: string; where: string; port: number }[]> {
  const out: { id: string; where: string; port: number }[] = [];
  for (const a of d.list()) {
    if (!(await d.probe(a)) || !(await d.waiting(a))) continue;
    out.push({ id: a.id, where: shortPath(a.stateDir, d.home), port: a.port });
  }
  return out;
}

export function testPersonSetupAction(d: TestPersonSetupDeps): HeldAction {
  const find = (args: Record<string, unknown>): Announced | string => {
    const id = typeof args.id === "string" ? args.id : "";
    if (!ID_RE.test(id)) return "name a test install by its id";
    const a = d.list().find((x) => x.id === id);
    return a ?? `no test install ${id} is waiting on this computer`;
  };
  const ready = async (args: Record<string, unknown>) => {
    const a = find(args);
    if (typeof a === "string") return a;
    if (!d.alive(a.pid)) return `test install ${a.id} isn't running`;
    if (!(await d.probe(a)))
      return `test install ${a.id}'s port doesn't answer as that install`;
    if (!(await d.waiting(a)))
      return `test install ${a.id} isn't a test install waiting for setup any more`;
    return a;
  };
  return {
    async check(args): Promise<HeldCheck> {
      const a = await ready(args);
      if (typeof a === "string") return { ok: false, error: a };
      const where = shortPath(a.stateDir, d.home);
      return {
        ok: true,
        personOnly: true,
        args: { id: a.id },
        summary: `set up the test person on test install ${a.id} (${where})`,
        params: { id: a.id, where },
        ...reviewLines([
          line(
            `Test install ${a.id}, state folder ${where}, on this computer.`,
            "ap.det.test_person_setup.which",
            { id: a.id, where },
          ),
          line(
            "Its live checks can then sign in there as its test person. It can't sign in anywhere else.",
            "ap.det.test_person_setup.what",
          ),
        ]),
      };
    },

    async run(args) {
      const a = await ready(args);
      const fail = (detail: string, reason: string) => {
        d.audit({
          verb: "test-person-setup",
          detail,
          outcome: "refused",
          reason,
        });
        return { ok: false, error: detail };
      };
      if (typeof a === "string") return fail(a, "not_ready");
      const where = shortPath(a.stateDir, d.home);
      const secret = d.readSecret(a.stateDir);
      if (!secret)
        return fail(
          `test install ${a.id} (${where}) has no web secret`,
          "no_secret",
        );
      const challenge = newChallenge();
      let res: { status: number; json: Record<string, unknown> };
      try {
        const grant = mintSetupGrant({
          secret,
          id: a.id,
          from: d.ownId,
          ttlSeconds: d.ttlSeconds(),
        });
        res = await d.post(
          a.port,
          personToken(secret),
          JSON.stringify({ grant, challenge }),
        );
      } catch {
        return fail(
          `couldn't reach test install ${a.id} (${where})`,
          "unreachable",
        );
      }
      if (res.status !== 200 || res.json.ok !== true) {
        const raw = typeof res.json.code === "string" ? res.json.code : "";
        const code = /^[a-z_]{1,40}$/.test(raw) ? raw : "refused";
        return fail(
          `test install ${a.id} (${where}) refused the setup: ${code}`,
          code,
        );
      }
      const want = identityAnswer(identityKey(secret), challenge);
      if (!want || res.json.answer !== want)
        return fail(
          `test install ${a.id} (${where}) didn't answer as that install`,
          "wrong_answer",
        );
      d.audit({
        verb: "test-person-setup",
        detail: `set up the test person on test install ${a.id} (${where})`,
      });
      return { ok: true, id: a.id, ready: true };
    },
  };
}
