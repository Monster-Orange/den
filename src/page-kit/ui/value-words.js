
const t = (key, vars) => globalThis.window?.denShell?.t?.(key, vars) ?? key;

const inEnglish = () => globalThis.window?.denShell?.lang?.() === "en";

function word(key, vars) {
  const w = t(key, vars);
  return w === key ? null : w;
}

const slug = (s) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");

export function dockerState(state) {
  return word(`val.docker.${slug(state)}`) ?? String(state ?? "");
}

export function tlsStrategy(strategy) {
  return word(`val.tls.${slug(strategy)}`) ?? String(strategy ?? "");
}

export function githubState(state) {
  return word(`val.gh.${slug(state)}`) ?? String(state ?? "");
}

export function statusVars(vars) {
  if (!vars || typeof vars.state !== "string") return vars;
  return { ...vars, state: githubState(vars.state) };
}

export function perfStatus(status) {
  return status === "passed"
    ? t("perf.passed")
    : status === "failed"
      ? t("perf.failed")
      : String(status ?? "");
}

const PERF_LABELS = {
  http_requests: "val.perf.httpReqs",
  iterations: "val.perf.iterations",
  virtual_users: "val.perf.vus",
  http_avg: "val.perf.httpAvg",
  http_p50: "val.perf.httpP50",
  http_p95: "val.perf.httpP95",
  http_p99: "val.perf.httpP99",
  http_max: "val.perf.httpMax",
  requests_sec: "val.perf.reqRate",
  iterations_sec: "val.perf.iterRate",
  failure_rate: "val.perf.failRate",
};

export function perfLabel(label) {
  const key = PERF_LABELS[slug(label)];
  return (key && word(key)) ?? String(label ?? "");
}

export function healthReason(error, ms) {
  const e = String(error ?? "").trim();
  if (!e || !globalThis.window?.denShell?.t) return null;
  if (inEnglish()) return null;
  return reasonWords(e, ms);
}

function reasonWords(e, ms) {
  let m;
  if ((m = /^(.*) \(twice in a row\)$/.exec(e)))
    return t("val.h.twice", {
      why: reasonWords(m[1], ms) ?? m[1],
    });
  if (/^container state unknown: /.test(e)) return t("val.h.dockerUnknown");
  if (e === "timeout" || /\bETIMEDOUT\b|\btimed out\b/i.test(e))
    return ms
      ? t("env.timedOut", { s: Math.max(1, Math.round(ms / 1000)) })
      : t("val.h.timeout");
  if ((m = /^no answer within (\d+)s$/.exec(e)))
    return t("val.h.noAnswer", { s: Number(m[1]) });
  if (e === "dns" || /\b(ENOTFOUND|EAI_AGAIN)\b/.test(e)) return t("val.h.dns");
  if (e === "no route (edge 404)") return t("val.h.noRoute");
  if (e === "fallback got non-2xx") return t("val.h.fallback");
  if ((m = /^killed \((\w+)\)$/.exec(e)))
    return t("val.h.killed", { signal: m[1] });
  if ((m = /^exit (\d+)$/.exec(e))) return t("val.h.exit", { code: m[1] });
  if (/\bECONNREFUSED\b/.test(e)) return t("val.h.refused");
  if (/\bECONNRESET\b|socket hang up/i.test(e)) return t("val.h.reset");
  if (
    e === "unreachable" ||
    e === "fetch failed" ||
    /\b(EHOSTUNREACH|ENETUNREACH|EHOSTDOWN)\b/.test(e)
  )
    return t("val.h.unreachable");
  if (/certificate|\bCERT_|\bSSL\b|\bTLS\b/i.test(e)) return t("val.h.tls");
  if ((m = /^(.+): no container$/.exec(e)))
    return t("val.h.noContainer", { name: m[1] });
  if ((m = /^([^\t]+)\t([^\t]+)\t(.*)$/.exec(e))) {
    const [, name, state, status] = m;
    if (/\(unhealthy\)/.test(status)) return t("val.h.unhealthy", { name });
    if (/\(health: starting\)/.test(status))
      return t("val.h.starting", { name });
    if (/\(healthy\)/.test(status)) return t("val.h.healthy", { name });
    return t("val.h.container", { name, state: dockerState(state) });
  }
  return null;
}

export function healthCellWords(r) {
  const raw = String(r.error ?? "").replace(/ \(twice in a row\)$/, "");
  if (r.ok === false && !r.status && raw === "fetch failed") {
    const target = r.url ?? r.check ?? r.label ?? "";
    const why = t("env.fetchFailedWhy", { url: target });
    return {
      what: t("env.fetchFailed"),
      why,
      title: [r.label, why].filter(Boolean).join(" — "),
    };
  }
  const sent = String(r.error ?? "").trim();
  const en = inEnglish();
  const known = en
    ? sent && globalThis.window?.denShell?.t
      ? reasonWords(sent, r.ms)
      : null
    : healthReason(r.error, r.ms);
  const why =
    known && en && known !== sent ? `${known} (${sent})` : (known ?? sent);
  const what = r.status
    ? String(r.status)
    : r.ok
      ? t("env.up")
      : (known ?? t("env.down"));
  return {
    what,
    why,
    title: [r.label, r.url ?? r.check, why].filter(Boolean).join(" — "),
  };
}
