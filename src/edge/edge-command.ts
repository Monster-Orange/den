import chalk from "chalk";
import { readBrand } from "../shared/brand.js";
import { readEdgeConfig, readWebPort } from "./config.js";
import { edgeDomains, edgeNames, routeUrl, webRouteHosts } from "./render.js";
import { portText } from "./publish-addresses.js";
import { caDir, caTrusted, edgeDown, trustCa, untrustCa } from "./runtime.js";
import {
  includedRouters,
  stackRouters,
  routerUrls,
  type IncludedRouter,
} from "./included.js";
import { listRejectedRoutes } from "./rejected-routes.js";
import {
  type EdgeStatus,
  edgeRoutes,
  edgeStatus,
  withHttpsServing,
} from "./status.js";
import { tlsYaml } from "./tls.js";
import { runEdgeUp } from "./up.js";
import {
  PROXIES,
  isProxyKind,
  proxyRoute,
  upstreamHostFor,
} from "./proxy-route.js";
import { portOwner } from "./port-owner.js";
import { addressWord } from "./address-words.js";
import { cliLanguage } from "./address-check.js";
import { readWebUrl, type WebUrl } from "./web-url.js";
import { isLoopbackUrl } from "./web-url-check.js";

export function denRouteTarget(
  w: WebUrl | null,
  edgeHost: string,
  httpPort: number,
): { host: string; listen: number; loopback: boolean } {
  return {
    host: edgeHost,
    listen: httpPort,
    loopback: isLoopbackUrl(w?.url),
  };
}
import { product } from "../shared/product.js";
import { ownEdgeNote } from "./server-peer.js";
import { printSharedEdge } from "./server-status.js";
import type { EdgeConfig } from "./types.js";

export function routeFor(args: readonly string[]): string | null {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--for") return args[i + 1] ?? null;
    if (args[i].startsWith("--for=")) return args[i].slice(6);
  }
  return null;
}

function includedUrl(r: IncludedRouter): string {
  return r.hosts.length ? routerUrls(r).join(", ") : r.name;
}

function publishedText(cfg: EdgeConfig, network: string): string {
  if (!cfg.ports)
    return `not published (reach it on Docker network ${network})`;
  return cfg.tls.strategy === "none"
    ? `host ${portText(cfg.publishAddresses, cfg.ports.http)} (http only)`
    : `host ${portText(cfg.publishAddresses, cfg.ports.http)} / ${portText(cfg.publishAddresses, cfg.ports.https)}`;
}

export async function cmdEdge(args: string[]): Promise<void> {
  const sub = args[0] ?? "status";
  const cfg = readEdgeConfig();
  const n = edgeNames(cfg.org);
  const published = publishedText(cfg, n.network);
  switch (sub) {
    case "up": {
      const rotateProof = args.includes("--rotate-proof");
      const { certs } = await runEdgeUp({
        cfg,
        takeOver: args.includes("--take-over"),
        rotateProof,
      });
      console.log(
        chalk.green(
          `✓ ${n.container} up — ${edgeDomains(cfg)
            .map((d) => `*.${d}`)
            .join(", ")}`,
        ),
      );
      printPortsAndLease(published);
      if (rotateProof)
        console.log("  proof  rotated: the old one no longer works");
      if (certs.issued)
        console.log(`  cert   issued for ${certs.names.join(", ")}`);
      if (cfg.tls.strategy === "mkcert" && caTrusted(cfg) === false)
        console.log(
          chalk.yellow(
            "  CA not trusted yet — run `edge trust` (asks for your password once)",
          ),
        );
      for (const name of Object.keys(cfg.routes))
        console.log(`  ${routeUrl(name, cfg)}`);
      return;
    }
    case "down":
      edgeDown(cfg);
      console.log(chalk.green(`✓ ${n.container} down`));
      return;
    case "trust":
      process.exitCode = trustCa(cfg);
      return;
    case "untrust":
      process.exitCode = untrustCa(cfg);
      return;
    case "route": {
      const kind = (routeFor(args.slice(1)) ?? "").toLowerCase();
      const lang = cliLanguage();
      if (!isProxyKind(kind))
        throw new Error(
          addressWord(lang, "routeUnknown", { cli: product().cli }),
        );
      const webPort = readWebPort();
      const w = readWebUrl();
      const { host, listen, loopback } = denRouteTarget(
        w,
        webRouteHosts(cfg, new Set([webPort]))[0]?.host ??
          `${product().cli}.${cfg.domain}`,
        cfg.ports?.http ?? 80,
      );
      if (loopback && w)
        process.stderr.write(
          `${w.url} names this machine only, so it is not this install's address: the route is for ${host}. Set the address: ${product().cli} web url https://${host}\n`,
        );
      const owner = portOwner(listen);
      const target = {
        host,
        listen,
        upstreamHost: upstreamHostFor(owner?.kind ?? null),
        upstreamPort: webPort,
        name: product().cli,
      };
      if (args.includes("--json")) {
        console.log(
          JSON.stringify(
            {
              kind,
              host,
              listen,
              upstream: `http://${target.upstreamHost}:${webPort}`,
              config: proxyRoute(kind, target),
            },
            null,
            2,
          ),
        );
        return;
      }
      process.stderr.write(
        addressWord(lang, "routeHelp", {
          host,
          port: webPort,
          title: readBrand().name,
        }) + "\n",
      );
      console.log(proxyRoute(kind, target));
      return;
    }
    case "routes": {
      for (const r of edgeRoutes(cfg))
        console.log(`${r.url.padEnd(52)} → ${r.upstream}`);
      const inc = includedRouters(cfg);
      for (const r of inc.routers)
        console.log(
          `${includedUrl(r).padEnd(52)} → ${r.upstream || "?"}  (${r.file})`,
        );
      const stk = stackRouters(cfg);
      for (const r of stk.routers)
        console.log(
          `${includedUrl(r).padEnd(52)} → ${r.upstream || "?"}  (stack: ${r.file})`,
        );
      printRejected(cfg.stateDir);
      for (const e of [...inc.errors, ...stk.errors])
        console.log(chalk.yellow(`${e.file}: not read (${e.error})`));
      return;
    }
    case "status": {
      if (await printSharedEdge()) return;
      const st = await withHttpsServing(edgeStatus(cfg), cfg);
      console.log(chalk.bold(`${readBrand().name} edge — ${st.org}`));
      console.log(`  container  ${st.container}: ${st.state}`);
      console.log(`  ports      ${published}`);
      console.log(`  domains    ${st.domains.join(", ")} (+ every subdomain)`);
      console.log(
        `  tls        ${tlsYaml(cfg.tls).replace(/^tls: /, "")}${cfg.tlsFrom === "implicit" ? " (implicit: edge.tls is not set)" : ""}`,
      );
      if (cfg.tls.strategy !== "none")
        console.log(
          `  CA         ${caDir(cfg)} — ${!st.ports ? "not needed: fronted" : st.caTrusted === null ? "unknown" : st.caTrusted ? "trusted" : "NOT trusted"}`,
        );
      if (st.certIssuedByDen)
        console.log(`  cert       ${st.certNames.join(", ")}`);
      else if (st.https.certs === "distribution")
        console.log(
          "  cert       the distribution's (tls: files): not minted by Den",
        );
      console.log(
        `  https      ${st.https.serving === null ? "not probed" : st.https.serving ? "serving" : "NOT serving"} — ${st.https.detail}`,
      );
      console.log(
        `  access log ${st.accessLog.enabled ? `on — masked into ${st.accessLog.log}` : "off (edge.access_log)"}`,
      );
      printStatusWarnings(st);
      return;
    }
    default:
      throw new Error(
        `Unknown edge command "${sub}". Use: up [--take-over] [--rotate-proof] | down | status | trust | untrust | routes | route --for ${PROXIES.join("|")}`,
      );
  }
}

function printPortsAndLease(published: string): void {
  console.log(`  ports  ${published}`);
  const leased = ownEdgeNote();
  if (leased) console.log(chalk.yellow(`  ! ${leased}`));
}

function printStatusWarnings(st: EdgeStatus): void {
  for (const w of st.accessLog.warnings) console.log(chalk.yellow(`  ⚠  ${w}`));
  for (const r of st.rejected)
    console.log(chalk.yellow(`  ⚠  rejected/${r.file}: ${r.code}`));
  for (const e of st.stackErrors)
    console.log(
      chalk.yellow(
        `  ⚠  ${e.file}: ${[e.code, e.error].filter(Boolean).join(" ")}`,
      ),
    );
}

function printRejected(stateDir: string): void {
  for (const r of listRejectedRoutes(stateDir))
    console.log(chalk.yellow(`rejected/${r.file}: ${r.code}`));
}
