import type * as http from "http";

export function applyKeepAlive(server: http.Server, seconds: number): void {
  server.keepAliveTimeout = Math.round(seconds * 1000);
  server.headersTimeout = server.keepAliveTimeout + 5_000;
}
