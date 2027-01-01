import * as http from "http";
import type { AddressInfo } from "net";

export interface FakeDeliveryHub {
  url: string;
  server: http.Server | null;
  streams: http.ServerResponse[];
  acks: { id: string; state: string }[];
  refusing: boolean;
}

export const fakeDeliveryHub = (): FakeDeliveryHub => ({
  url: "",
  server: null,
  streams: [],
  acks: [],
  refusing: true,
});

export function closeFakeDeliveryHub(hub: FakeDeliveryHub): void {
  for (const r of hub.streams) r.end();
  hub.server?.closeAllConnections();
  hub.server?.close();
}

export function startFakeDeliveryHub(
  hub: FakeDeliveryHub,
  token: string,
): Promise<void> {
  hub.server = http.createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (hub.refusing || req.headers.authorization !== `Bearer ${token}`) {
      req.resume();
      return json(401, { error: "unauthorized" });
    }
    if (p === "/connect/whoami")
      return json(200, {
        install: "den on test-box",
        role: "member",
        login: "pat",
        person: { id: "u_me" },
        company: { slug: "acme-co", name: "Acme" },
      });
    if (p === "/api/installs/self/deliveries/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": hello\n\n");
      hub.streams.push(res);
      req.on("close", () => {
        hub.streams = hub.streams.filter((x) => x !== res);
      });
      return;
    }
    const ack = /^\/api\/installs\/self\/deliveries\/([^/]+)\/ack$/.exec(p);
    if (ack && req.method === "POST") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const b = JSON.parse(raw) as { state: string };
        hub.acks.push({ id: decodeURIComponent(ack[1]!), state: b.state });
        json(200, { ok: true });
      });
      return;
    }
    req.resume();
    return json(404, { error: "not_found" });
  });
  return new Promise((done) =>
    hub.server!.listen(0, "localhost", () => {
      hub.url = `http://localhost:${(hub.server!.address() as AddressInfo).port}`;
      done();
    }),
  );
}
