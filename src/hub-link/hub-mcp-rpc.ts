import type * as http from "http";

export function readRequest(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((done) => {
    const got: Buffer[] = [];
    const end = () => done(Buffer.concat(got));
    req.on("data", (c: Buffer) => got.push(c));
    req.once("end", end);
    req.once("error", end);
    req.once("close", end);
  });
}

export function rpcMethod(body: Buffer | null): string | null {
  if (!body) return "";
  try {
    const v = JSON.parse(body.toString("utf8")) as { method?: unknown } | null;
    return typeof v?.method === "string" ? v.method : "";
  } catch {
    return null;
  }
}
