import type * as http from "http";
import { identityBody } from "../sign-in/den-identity.js";
import { adoptedAnswer } from "./adopted-guard.js";
import type { AddressState, PortState } from "./address-check.js";

export interface EdgeNow {
  container: string;
  state: string;
  ports: PortState[] | null;
  publish: boolean;
}

export interface AddressRouteDeps {
  key: () => Buffer | null;
  check: () => Promise<AddressState>;
  edge: () => Promise<EdgeNow | null>;
  cacheMs: () => number;
  setPublishOff: () => void;
  takeOver: (container: string) => Promise<void>;
  isAgent: (req: http.IncomingMessage) => boolean;
  log?: (line: string) => void;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

export type AddressView = AddressState & {
  edge: EdgeNow | null;
  publishSet?: boolean;
};

let last: { at: number; view: AddressView } | null = null;
let running: Promise<AddressView> | null = null;

export function resetAddressCache(): void {
  last = null;
  running = null;
}

async function fresh(d: AddressRouteDeps): Promise<AddressView> {
  running ??= (async () => {
    try {
      const [state, edge] = await Promise.all([d.check(), d.edge()]);
      const view: AddressView = { ...state, edge };
      last = { at: Date.now(), view };
      return view;
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function addressView(d: AddressRouteDeps): Promise<AddressView> {
  if (last && Date.now() - last.at <= d.cacheMs()) return last.view;
  return fresh(d);
}

export async function handleAddressRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: AddressRouteDeps,
): Promise<boolean> {
  if (pathname === "/api/den-identity") {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    const c = new URL(req.url ?? "/", "http://den.invalid").searchParams.get(
      "c",
    );
    const key = d.key();
    const body = key ? identityBody(key, c) : null;
    res.writeHead(body ? 200 : 400, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(body ?? { error: "no challenge" }));
    return true;
  }
  if (pathname === "/api/edge/address" && req.method === "GET") {
    try {
      d.sendJson(res, { ok: true, ...(await addressView(d)) });
    } catch (e) {
      d.sendJson(res, { ok: false, error: (e as Error).message }, 500);
    }
    return true;
  }
  if (
    (pathname === "/api/edge/address/check" ||
      pathname === "/api/edge/address/take-over") &&
    req.method === "POST"
  ) {
    if (d.isAgent(req)) {
      d.sendJson(
        res,
        { ok: false, error: "only a person checks or changes the edge here" },
        403,
      );
      return true;
    }
    try {
      if (pathname === "/api/edge/address/take-over") {
        const before = await fresh(d);
        const o = before.owner;
        if (!o || o.kind !== "container" || !o.denEdge) {
          d.sendJson(
            res,
            {
              ok: false,
              error:
                "what holds the port is not an old Den edge; Den takes over only its own",
            },
            409,
          );
          return true;
        }
        d.log?.(`edge: taking port ${before.port} over from ${o.name}`);
        await d.takeOver(o.name);
        d.sendJson(res, { ok: true, ...(await fresh(d)) });
        return true;
      }
      const view = await fresh(d);
      let publishSet = false;
      if (
        view.wantedAnswer === "den" &&
        view.edge &&
        view.edge.publish &&
        view.edge.state !== "running"
      ) {
        d.setPublishOff();
        publishSet = true;
        d.log?.(
          `edge: ${view.wanted} reaches Den through another proxy; edge.publish: false set`,
        );
        if (last)
          last.view = {
            ...last.view,
            edge: { ...view.edge, publish: false, ports: null },
          };
      }
      d.sendJson(res, {
        ok: true,
        ...(last?.view ?? view),
        ...(publishSet ? { publishSet } : {}),
      });
    } catch (e) {
      const adopted = adoptedAnswer(e);
      d.sendJson(
        res,
        adopted ?? { ok: false, error: (e as Error).message },
        adopted ? 409 : 500,
      );
    }
    return true;
  }
  return false;
}
