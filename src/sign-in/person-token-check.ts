import type * as http from "http";
import {
  notTestBedRefusal,
  TEST_PERSON_HEADER,
  testPersonCredentialRefusal,
} from "../test-installs/test-person.js";

export type PersonTokenPlace = "ok" | "in_agent" | "unknown";
export type PersonTokenFrom = (req: http.IncomingMessage) => PersonTokenPlace;
export type PersonTokenCode = "person_token_in_agent" | "person_token_unplaced";

interface Who {
  kind: string;
  testPerson?: true;
}

interface PersonCtx {
  testBed?: () => boolean;
  personTokenFrom?: PersonTokenFrom;
}

function refused<C extends string, P = never>(
  code: C,
  error: string,
  principal?: P,
) {
  const refusal: {
    ok: false;
    status: 403;
    code: C;
    error: string;
    principal?: P;
  } = { ok: false, status: 403, code, error };
  if (principal) refusal.principal = principal;
  return { refusal };
}

export function personChecks<P extends Who>(
  ctx: PersonCtx,
  req: http.IncomingMessage,
  principal: P | null,
  beyond: boolean,
  bearer: unknown,
) {
  let who = principal;
  if (req.headers[TEST_PERSON_HEADER] !== undefined) {
    if (!who || who.kind !== "person" || beyond)
      return refused("test_person_refused", testPersonCredentialRefusal());
    if (!ctx.testBed?.())
      return refused("not_test_bed", notTestBedRefusal(), who);
    who = { ...who, testPerson: true as const };
  }
  if (who?.kind !== "person" || who.testPerson || !bearer)
    return { principal: who };
  const from = ctx.personTokenFrom?.(req) ?? "ok";
  if (from === "in_agent")
    return refused(
      "person_token_in_agent",
      "The person's token works only from the person's own terminal, and this call came from an agent's processes. Nothing ran.",
    );
  if (from === "unknown")
    return refused(
      "person_token_unplaced",
      "Den couldn't tell which process sent the person's token, so it was refused. Try again; if it keeps happening, run the command in your own terminal. Nothing ran.",
    );
  return { principal: who };
}
