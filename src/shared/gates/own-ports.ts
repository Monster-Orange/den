import * as net from "net";

const KEY = Symbol.for("den.gate.ownPorts");
interface Registry {
  live: Map<number, number>;
  claimed: Set<number>;
}
type Proto = { listen: (...a: unknown[]) => unknown; [KEY]?: Registry };

function registry(): Registry {
  const proto = net.Server.prototype as unknown as Proto;
  if (proto[KEY]) return proto[KEY];
  const reg: Registry = { live: new Map(), claimed: new Set() };
  proto[KEY] = reg;
  const listen = proto.listen;
  proto.listen = function (this: net.Server, ...a: unknown[]) {
    this.once("listening", () => {
      const at = this.address();
      if (!at || typeof at !== "object") return;
      const port = at.port;
      reg.live.set(port, (reg.live.get(port) ?? 0) + 1);
      this.once("close", () => {
        const n = (reg.live.get(port) ?? 1) - 1;
        if (n > 0) reg.live.set(port, n);
        else reg.live.delete(port);
      });
    });
    return listen.apply(this, a);
  };
  return reg;
}
registry();

export function ownPorts(): { has(port: number): boolean } {
  const reg = registry();
  return { has: (port) => reg.live.has(port) || reg.claimed.has(port) };
}

export function boxOwnPort(port: number): void {
  registry().claimed.add(port);
}
