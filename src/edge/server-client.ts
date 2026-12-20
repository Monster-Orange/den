import * as http from "http";
import * as os from "os";
import * as path from "path";
import { MAX_SOCKET_PATH } from "../sessions/paths.js";

export const API_VERSION = 1;

export type TlsSource =
  | { strategy: "none" }
  | { strategy: "mkcert"; ca?: string }
  | { strategy: "files"; cert: string; key: string; ca?: string };

export interface DomainRequest {
  name: string;
  aliases?: string[];
  tls?: TlsSource;
}

export interface DenRequest {
  label: string;
  root: string;
  names: string[];
  domains: DomainRequest[];
  preferredPort?: number;
  listening?: boolean;
}

export interface Lease {
  port: number;
  urls: string[];
  proof: string;
  token?: string;
}

export interface EdgeStatus {
  version: string;
  container: string;
  stateDir: string;
  https: boolean;
  publish: boolean;
  docker: boolean;
}

export type EdgeErrorCode =
  | "name_taken"
  | "domain_conflict"
  | "already_running"
  | "port_pool_full"
  | "token_mismatch"
  | "route_invalid"
  | "cert_failed"
  | "docker_down"
  | "bad_request"
  | "not_found"
  | "internal";

export interface EdgeErrorDetail {
  host?: string;
  owner?: string;
  reason?: string;
}

export class EdgeError extends Error {
  readonly host?: string;
  readonly owner?: string;
  readonly reason?: string;

  constructor(
    readonly code: EdgeErrorCode,
    { host, owner, reason }: EdgeErrorDetail = {},
  ) {
    super(
      [code, reason, host, owner && `(${owner})`].filter(Boolean).join(" "),
    );
    this.host = host;
    this.owner = owner;
    this.reason = reason;
  }
}

export const edgeSocket = (env: NodeJS.ProcessEnv = process.env): string =>
  env.DEN_EDGE_SOCKET ||
  path.join(os.homedir(), ".local", "share", "den-edge", "api.sock");

export interface EdgeClientOptions {
  socket?: string;
  timeoutMs?: number;
}

export type ServerStatus = EdgeStatus & {
  api: number;
  domains: { name: string; aliases: string[]; tls: string }[];
};

export type Applied = { applied: boolean; problem?: EdgeErrorCode };
export type Registration = Lease & Applied & { conflicts: string[] };

function tooLong(socketPath: string): Error | null {
  const bytes = Buffer.byteLength(socketPath);
  if (bytes <= MAX_SOCKET_PATH) return null;
  return Object.assign(
    new Error(
      `the shared edge server's socket path is ${bytes} bytes, over the ${MAX_SOCKET_PATH}-byte limit for a unix socket: ${socketPath}`,
    ),
    { code: "socket_path_too_long", path: socketPath, bytes },
  );
}

export function connectEdge(options: EdgeClientOptions = {}) {
  const socketPath = options.socket ?? edgeSocket();
  const timeout = options.timeoutMs ?? 30_000;

  const request = <T>(
    method: string,
    route: string,
    body?: unknown,
    token?: string,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const refused = tooLong(socketPath);
      if (refused) return reject(refused);
      const headers = {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      };
      const req = http.request(
        { socketPath, method, path: route, headers, timeout },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("error", reject);
          res.on("end", () => {
            let answer: {
              error?: EdgeErrorDetail & { code: EdgeErrorCode };
            };
            try {
              answer = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
            } catch {
              reject(new EdgeError("internal", { reason: "unparsable" }));
              return;
            }
            if (answer.error)
              reject(new EdgeError(answer.error.code, answer.error));
            else resolve(answer as T);
          });
        },
      );
      req.on("timeout", () =>
        req.destroy(new Error(`no answer from ${socketPath}`)),
      );
      req.on("error", reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });

  const seg = encodeURIComponent;
  const status = () => request<ServerStatus>("GET", "/v1/status");

  return {
    request,
    status,
    available: (): Promise<boolean> =>
      status().then(
        (s) => s.api === API_VERSION,
        () => false,
      ),
    async register(
      id: string,
      den: DenRequest,
      token?: string,
    ): Promise<Registration> {
      const conflicts: string[] = [];
      let body = den;
      for (;;) {
        try {
          const lease = await request<Lease & Applied>(
            "PUT",
            `/v1/dens/${seg(id)}`,
            body,
            token,
          );
          return { ...lease, conflicts };
        } catch (e) {
          if (
            !(e instanceof EdgeError) ||
            e.code !== "domain_conflict" ||
            conflicts.includes(e.host!)
          )
            throw e;
          conflicts.push(e.host!);
          body = {
            ...body,
            domains: body.domains.map((d) =>
              d.name === e.host ? { name: d.name, aliases: d.aliases } : d,
            ),
          };
        }
      }
    },
    newPort: (id: string, reason: string, token: string) =>
      request<{ port: number } & Applied>(
        "POST",
        `/v1/dens/${seg(id)}/port`,
        { reason },
        token,
      ),
  };
}

export type EdgeClient = ReturnType<typeof connectEdge>;
