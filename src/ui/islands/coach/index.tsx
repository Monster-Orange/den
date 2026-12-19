import { createRoot } from "react-dom/client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore, useCallback } from "react";
import { denQuery } from "../query/entry.js";
import { buttonClass } from "../../../../packages/den-ui/src/button.js";
import type {
  CoachImprovedShape,
  CoachPage,
  CoachPageFinding,
} from "../../../coach/page-shape.js";
import { MEASURED_IN } from "./keys.js";
import { COACH_CSS } from "./styles.js";

type Vars = Record<string, unknown>;

export interface CoachMountOptions {
  t: (key: string, vars?: Vars) => string;
  lang: string;
  when: (iso: string) => string;
  load: () => Promise<CoachPage>;
  refresh: () => Promise<void>;
  run: () => Promise<unknown>;
  turnOn: (button: HTMLElement) => Promise<unknown>;
  dismiss: (button: HTMLElement) => Promise<unknown>;
  tell: (button: HTMLElement) => Promise<unknown>;
  improve: (button: HTMLElement) => void;
  extra: (id: string) => { state: string; html: string } | null;
  foot: () => string;
  subscribe: (fn: () => void) => () => void;
  version: () => number;
  numbers: (el: HTMLElement) => void;
}

const KEY = ["coach", "page"] as const;
const RECHECK_MS = 3000;

function changeText(
  o: CoachMountOptions,
  kind: string,
  im: CoachImprovedShape,
  earlier?: boolean,
): string {
  const when = o.when(im.at);
  const { before: was, after: now } = im;
  if (was === null) return o.t("co.pg.pending", { when });
  if (now === null) return o.t("co.pg.cleared", { when });
  if (now === was) return o.t("co.pg.same", { when, now });
  const down = now < was;
  const unit = MEASURED_IN[kind as keyof typeof MEASURED_IN];
  const change = o.t(`co.pg.${down ? "down" : "up"}.${unit}`, { was, now });
  if (earlier) return o.t("co.pg.earlier.line", { change, when });
  const better = down !== (kind === "ask_r12");
  return o.t(better ? "co.pg.improved" : "co.pg.worse", { change, when });
}

function Finding({
  f,
  o,
  earlier,
}: {
  f: CoachPageFinding;
  o: CoachMountOptions;
  earlier?: boolean;
}) {
  const { t } = o;
  const [busy, setBusy] = useState(false);
  const act =
    (fn: (button: HTMLElement) => Promise<unknown>) =>
    async (e: React.MouseEvent<HTMLElement>) => {
      const button = e.currentTarget;
      setBusy(true);
      try {
        await fn(button);
      } finally {
        setBusy(false);
      }
    };
  const applying = earlier ? null : o.extra(f.id);
  const state = applying?.state;
  const im = f.improved;
  return (
    <li className="cp-f" data-finding={f.id}>
      <div className="cp-ft">
        <b>
          {f.kind === "denials"
            ? f.detail?.perDay === undefined
              ? t("co.pg.title.denials.any", { agent: f.agent })
              : t("co.pg.title.denials", {
                  agent: f.agent,
                  n: f.detail.perDay,
                })
            : t(`co.pg.title.${f.kind}`, { agent: f.agent })}
        </b>
        {!earlier && (
          <p>
            {t(`co.pg.cost.${f.cost.unit}`, {
              n: f.cost.count,
              ...(f.detail?.of === undefined ? {} : { of: f.detail.of }),
              ...(f.detail?.limit === undefined
                ? {}
                : { limit: f.detail.limit }),
            })}
          </p>
        )}
        <small>
          {t("co.pg.where", { agent: f.agent, project: f.project })}
        </small>
        {im && (
          <p className="cp-im" data-improved="">
            {changeText(o, f.kind, im, earlier)}
          </p>
        )}
        {applying && (
          <div dangerouslySetInnerHTML={{ __html: applying.html }} />
        )}
      </div>
      {!earlier && (
        <div className="cp-fb">
          {state !== "waiting" && (
            <button
              type="button"
              className={buttonClass("ghost")}
              data-act="dismiss"
              data-id={f.id}
              disabled={busy}
              onClick={act(o.dismiss)}
            >
              {t("co.f.dismiss")}
            </button>
          )}
          <button
            type="button"
            className={buttonClass()}
            data-act="tell"
            data-id={f.id}
            disabled={busy}
            aria-label={t("co.im.tell", { agent: f.agent })}
            onClick={act(o.tell)}
          >
            {t("co.pg.tell")}
          </button>
          {f.canImprove && state !== "waiting" && state !== "applied" && (
            <button
              type="button"
              className={buttonClass("primary")}
              data-act="improve"
              data-id={f.id}
              disabled={busy}
              onClick={(e) => o.improve(e.currentTarget)}
            >
              {t(
                state === "denied"
                  ? "co.ap.again"
                  : state === "failed"
                    ? "co.ap.retry"
                    : "co.im.improve",
              )}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Section({
  part,
  head,
  sub,
  n,
  children,
}: {
  part: string;
  head: string;
  sub?: string;
  n: number;
  children: React.ReactNode;
}) {
  return (
    <section className="cp-s" data-part={part}>
      <h3>
        {head} <span>{n}</span>
      </h3>
      {sub && <p className="cp-sub">{sub}</p>}
      {children}
    </section>
  );
}

function Numbers({ o }: { o: CoachMountOptions }) {
  const slot = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) o.numbers(el);
    },
    [o],
  );
  return (
    <details className="cp-s cp-n" data-part="numbers">
      <summary>{o.t("co.pg.numbers")}</summary>
      <div ref={slot} />
    </details>
  );
}

function dayTime(o: CoachMountOptions, iso: string): string {
  const at = new Date(iso);
  const next = new Date();
  next.setDate(next.getDate() + 1);
  const key =
    at.toDateString() === new Date().toDateString()
      ? "co.pg.today"
      : at.toDateString() === next.toDateString()
        ? "co.pg.tomorrow"
        : null;
  if (!key) return o.when(iso);
  const clock = new Intl.DateTimeFormat(o.lang, {
    hour: "numeric",
    minute: "2-digit",
  });
  return o.t(key, { time: clock.format(at) });
}

function RunLine({ d, o }: { d: CoachPage; o: CoachMountOptions }) {
  const { t } = o;
  const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await o.refresh();
    } finally {
      setBusy(false);
    }
  };
  const r = d.run;
  const primary = d.state === "first";
  const runBtn = (label: string, disabled = false) => (
    <button
      type="button"
      className={buttonClass(primary ? "primary" : "secondary")}
      data-act="run"
      disabled={disabled || busy}
      onClick={() => void go(o.run)}
    >
      {label}
    </button>
  );
  if (d.state === "off")
    return (
      <div className="cp-run" data-part="run">
        <p>{t("co.pg.off")}</p>
        <button
          type="button"
          className={buttonClass("primary")}
          data-act="turn-on"
          disabled={busy}
          onClick={(e) => {
            const button = e.currentTarget;
            void go(() => o.turnOn(button));
          }}
        >
          {t("co.pg.turnOn")}
        </button>
      </div>
    );
  if (d.state === "running") {
    const p = r.progress ?? { done: 0, total: 0 };
    const w = p.total ? Math.round((p.done / p.total) * 100) : 0;
    return (
      <div className="cp-run cp-running" data-part="run" aria-live="polite">
        <p>{t("co.pg.running", { done: p.done, total: p.total })}</p>
        <div
          className="cp-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={w}
        >
          <i style={{ width: `${w}%` }} />
        </div>
      </div>
    );
  }
  if (d.state === "first")
    return (
      <div className="cp-run" data-part="run" data-note="first">
        <p>{t("co.pg.first")}</p>
        {runBtn(t("co.run"))}
      </div>
    );
  if (d.state === "failed" && r.failed)
    return (
      <div className="cp-run cp-bad" data-part="run" data-failed="">
        <p>
          {t("co.pg.failed", {
            when: o.when(r.failed.at),
            agent: r.failed.agentId,
            reason: t(`co.pg.reason.${r.failed.reasonCode}`),
          })}{" "}
          {t(
            r.failed.retryHelps ? "co.pg.failed.retry" : "co.pg.failed.noretry",
          )}{" "}
          {t("co.pg.failed.shown")}
        </p>
        {runBtn(t("co.runAgain"))}
      </div>
    );
  return (
    <div className="cp-run" data-part="run">
      <p>
        {r.lastAt
          ? t("co.pg.run.line", {
              last: dayTime(o, r.lastAt),
              next: r.nextAt ? dayTime(o, r.nextAt) : "",
            })
          : t("co.pg.run.never", {
              next: r.nextAt ? dayTime(o, r.nextAt) : "",
            })}
      </p>
      {runBtn(t("co.run"))}
    </div>
  );
}

function CoachView({ o }: { o: CoachMountOptions }) {
  const { t } = o;
  const q = useQuery({
    queryKey: KEY,
    queryFn: o.load,
    refetchInterval: (query) =>
      query.state.data?.state === "running" ? RECHECK_MS : false,
  });
  useSyncExternalStore(o.subscribe, o.version);
  const d = q.data;
  if (!d) return null;
  const list = d.state !== "off" && d.state !== "first";
  return (
    <div className="cp" data-coach-page="" data-state={d.state}>
      <h2>{t("co.pg.h")}</h2>
      <p className="cp-sub">{t("co.pg.sub")}</p>
      <RunLine d={d} o={o} />
      {list && (
        <>
          <Section part="worth" head={t("co.pg.worth")} n={d.worth.length}>
            {d.worth.length ? (
              <ul>
                {d.worth.map((f) => (
                  <Finding key={f.id} f={f} o={o} />
                ))}
              </ul>
            ) : (
              <p className="cp-none" data-note="none-worth">
                {t("co.pg.noworth")}
              </p>
            )}
          </Section>
          {d.also.length > 0 && (
            <Section
              part="also"
              head={t("co.pg.also")}
              sub={t("co.pg.also.sub")}
              n={d.also.length}
            >
              <ul>
                {d.also.map((f) => (
                  <Finding key={f.id} f={f} o={o} />
                ))}
              </ul>
            </Section>
          )}
          {d.earlier.length > 0 && (
            <Section
              part="earlier"
              head={t("co.pg.earlier")}
              n={d.earlier.length}
            >
              <ul>
                {d.earlier.map((f) => (
                  <Finding key={f.id} f={f} o={o} earlier />
                ))}
              </ul>
            </Section>
          )}
          <div dangerouslySetInnerHTML={{ __html: o.foot() }} />
          <Numbers o={o} />
        </>
      )}
    </div>
  );
}

let sheet: CSSStyleSheet | null = null;
const styled = () => {
  if (sheet) return;
  sheet = new CSSStyleSheet();
  sheet.replaceSync(COACH_CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};

export function mountCoach(
  root: HTMLElement,
  o: CoachMountOptions,
): () => void {
  styled();
  const r = createRoot(root);
  r.render(
    <QueryClientProvider client={denQuery.client}>
      <CoachView o={o} />
    </QueryClientProvider>,
  );
  return () => r.unmount();
}
