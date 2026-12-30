import { createRoot } from "react-dom/client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  useState,
  useSyncExternalStore,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { denQuery } from "../query/entry.js";
import { buttonClass } from "../../../../packages/den-ui/src/button.js";
import type {
  CoachImprovedShape,
  CoachPage,
  CoachPageFinding,
} from "../../../coach/page-shape.js";
import { MEASURED_IN } from "./keys.js";
import { MeasuresView, toAddress, type MeasuresPayload } from "./measures.js";
import { COACH_CSS } from "./styles.js";

type Vars = Record<string, unknown>;

export interface CoachMountOptions {
  t: (key: string, vars?: Vars) => string;
  lang: string;
  when: (iso: string) => string;
  day: (iso: string, zone?: string) => string;
  clock: (iso: string) => string;
  load: () => Promise<CoachPage>;
  measures: () => Promise<MeasuresPayload>;
  refresh: () => Promise<void>;
  run: () => Promise<unknown>;
  turnOn: (button: HTMLElement) => Promise<unknown>;
  dismiss: (button: HTMLElement) => Promise<unknown>;
  tell: (button: HTMLElement) => Promise<unknown>;
  start: (
    button: HTMLElement,
    agent: string,
    project: string,
  ) => Promise<unknown>;
  improve: (button: HTMLElement) => void;
  tabs?: {
    tabsHtml: (model: object) => string;
    hydrateTabs: (
      el: HTMLElement | null,
      opts: { onChange: (id: string) => void },
    ) => { destroy: () => void };
  };
  extra: (id: string) => { state?: string; html: string } | null;
  foot: () => string;
  refusal?: (id: string) => string;
  subscribe: (fn: () => void) => () => void;
  version: () => number;
  numbers: (el: HTMLElement) => void;
  numbersHead: () => string;
}

const KEY = ["coach", "page"] as const;
const RECHECK_MS = 3000;

const worsened = (kind: string, im: CoachImprovedShape): boolean =>
  im.before !== null &&
  im.after !== null &&
  im.after !== im.before &&
  im.after < im.before === (kind === "ask_r12");

function changeText(
  o: CoachMountOptions,
  kind: string,
  im: CoachImprovedShape,
  earlier?: boolean,
): string {
  const when = o.day(im.at);
  const { before: was, after: now } = im;
  if (was === null) return o.t("co.pg.pending", { when });
  if (now === null) return o.t("co.pg.cleared", { when });
  if (now === was) return o.t("co.pg.same", { when, now });
  const down = now < was;
  const unit = MEASURED_IN[kind as keyof typeof MEASURED_IN];
  const change = o.t(`co.pg.${down ? "down" : "up"}.${unit}`, { was, now });
  const better = down !== (kind === "ask_r12");
  if (better && earlier)
    return o.t("co.pg.earlier.line", {
      what: o.t(`co.pg.did.${kind}`),
      change,
      when,
    });
  return o.t(better ? "co.pg.improved" : "co.pg.worse", { change, when });
}

function FindingButtons({
  f,
  o,
  state,
}: {
  f: CoachPageFinding;
  o: CoachMountOptions;
  state: string | undefined;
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
  const applied = f.applied;
  return (
    <div className="cp-fb">
      {applied && (
        <span className="cp-said" data-applied="" data-apply-state="applied">
          {t("co.pg.applied", { when: stamp(o, applied.at) })}
          {applied.undo && (
            <>
              {" · "}
              <button
                type="button"
                className="co-link"
                data-act="coach-unapply"
                data-id={f.id}
              >
                {t("co.ap.undo")}
              </button>
            </>
          )}
        </span>
      )}
      {!applied && state !== "waiting" && (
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
      {f.stopped && !applied && (
        <button
          type="button"
          className={buttonClass()}
          data-act="start"
          data-id={f.id}
          disabled={busy}
          aria-label={t("co.pg.start", { agent: f.agent })}
          onClick={act((b) => o.start(b, f.agent, f.project))}
        >
          <span className="cp-wide">
            {t("co.pg.start", { agent: f.agent })}
          </span>
          <span className="cp-narrow">{t("sa.start")}</span>
        </button>
      )}
      {f.told && !applied && (
        <span className="cp-said" data-told="">
          {t(f.waits ? "co.pg.told.waits" : "co.pg.told", {
            agent: f.agent,
            when: stamp(o, f.told),
          })}
        </span>
      )}
      {!f.told && !applied && state !== "applied" && state !== "waiting" && (
        <>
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
        </>
      )}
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
  );
}

function Finding({ f, o }: { f: CoachPageFinding; o: CoachMountOptions }) {
  const { t } = o;
  const applied = f.applied;
  const applying = applied ? null : o.extra(f.id);
  const state = applying?.state;
  const refused = applied ? o.refusal?.(f.id) : "";
  const im = f.improved;
  return (
    <li className="cp-f" data-finding={f.id}>
      <div className="cp-ft">
        <b>
          {f.kind === "denials"
            ? f.detail?.perDay === undefined
              ? t("co.pg.title.denials.any", { agent: f.agent })
              : t(
                  f.detail.perDay === 1
                    ? "co.pg.title.denialsOnce"
                    : "co.pg.title.denials",
                  {
                    agent: f.agent,
                    n: f.detail.perDay,
                  },
                )
            : t(`co.pg.title.${f.kind}`, { agent: f.agent })}
        </b>
        <p>
          {t(`co.pg.cost.${f.cost.unit}`, {
            n: f.cost.count,
            ...(f.detail?.of === undefined ? {} : { of: f.detail.of }),
            ...(f.detail?.limit === undefined ? {} : { limit: f.detail.limit }),
          })}
        </p>
        <small>
          {t("co.pg.where", { agent: f.agent, project: f.project })}
          {f.stopped && (
            <span data-stopped="">
              {" · "}
              {t("co.pg.notrunning")}
            </span>
          )}
        </small>
        {im && (
          <p
            className={worsened(f.kind, im) ? "cp-im cp-worse" : "cp-im"}
            data-improved=""
          >
            {changeText(o, f.kind, im)}
          </p>
        )}
        {refused && <div dangerouslySetInnerHTML={{ __html: refused }} />}
        {applying && (
          <div dangerouslySetInnerHTML={{ __html: applying.html }} />
        )}
      </div>
      <FindingButtons f={f} o={o} state={state} />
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
  n?: number;
  children: React.ReactNode;
}) {
  return (
    <section className="cp-s" data-part={part}>
      <h3>
        {head} {n !== undefined && <span>{n}</span>}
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
  const head = o.numbersHead();
  if (!head) return null;
  return (
    <details className="cp-s cp-n" data-part="numbers">
      <summary>{head}</summary>
      <div ref={slot} />
    </details>
  );
}

function dayTime(o: CoachMountOptions, iso: string): string {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  const on = o.day(iso);
  const key =
    on === o.day(new Date().toISOString())
      ? "co.pg.today"
      : on === o.day(next.toISOString())
        ? "co.pg.tomorrow"
        : null;
  return key ? o.t(key, { time: o.clock(iso) }) : o.when(iso);
}

function stamp(o: CoachMountOptions, iso: string): string {
  const today = o.day(iso) === o.day(new Date().toISOString());
  return today ? o.clock(iso) : o.when(iso);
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
        <p>
          {r.nextAt ? (
            t("co.pg.first", { time: o.clock(r.nextAt) })
          ) : (
            <NotScheduled t={t} />
          )}
        </p>
        {runBtn(t("co.run"))}
      </div>
    );
  if (d.state === "failed" && r.failed) {
    const { at, agentId, reasonCode, retryHelps } = r.failed;
    const said = agentId
      ? [
          t("co.pg.failed", {
            when: o.when(at),
            agent: agentId,
            reason: t(`co.pg.reason.${reasonCode}`),
          }),
          t(retryHelps ? "co.pg.failed.retry" : "co.pg.failed.noretry"),
        ]
      : [t("co.pg.failed.general", { when: o.when(at) })];
    if (r.lastAt) said.push(t("co.pg.failed.shown"));
    return (
      <div className="cp-run cp-bad" data-part="run" data-failed="">
        <p>{said.join(" ")}</p>
        {runBtn(t("co.runAgain"))}
      </div>
    );
  }
  return (
    <div className="cp-run" data-part="run">
      <p>
        {r.nextAt ? (
          r.lastAt ? (
            t("co.pg.run.line", {
              last: dayTime(o, r.lastAt),
              next: dayTime(o, r.nextAt),
            })
          ) : (
            t("co.pg.run.never", { next: dayTime(o, r.nextAt) })
          )
        ) : (
          <>
            {r.lastAt &&
              `${t("co.pg.run.ran", { last: dayTime(o, r.lastAt) })} `}
            <NotScheduled t={t} />
          </>
        )}
      </p>
      {runBtn(t("co.run"))}
    </div>
  );
}

function NotScheduled({ t }: { t: CoachMountOptions["t"] }) {
  return (
    <>
      {t("co.pg.run.none")}{" "}
      <a className="co-link" href="/?settings=agents.coach_run_at">
        {t("co.pg.run.set")}
      </a>
    </>
  );
}

const VIEWS = ["findings", "measures"] as const;
type View = (typeof VIEWS)[number];

function Views({
  o,
  view,
  count,
  choose,
}: {
  o: CoachMountOptions;
  view: View;
  count: number;
  choose: (v: View) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const kit = o.tabs!;
  const html = kit.tabsHtml({
    kind: "switch",
    label: o.t("co.ms.views"),
    chosen: view,
    items: VIEWS.map((id) => ({
      id,
      text: o.t(`co.ms.view.${id}`),
      ...(id === "findings" && count ? { count } : {}),
    })),
  });
  // effect: DOM event listeners of the kit's tabs
  useEffect(() => {
    const tabs = kit.hydrateTabs(el.current, {
      onChange: (id) => choose(id as View),
    });
    return () => tabs.destroy();
  }, [html, choose, kit]);
  return (
    <div
      ref={el}
      className="cp-views"
      dangerouslySetInnerHTML={{ __html: html }}
    />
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
  const [view, setView] = useState<View>(() =>
    new URLSearchParams(location.search).get("view") === "measures"
      ? "measures"
      : "findings",
  );
  const choose = useCallback((v: View) => {
    toAddress({ view: v === "findings" ? "" : v });
    setView(v);
  }, []);
  const d = q.data;
  if (!d) return null;
  const list =
    d.state !== "off" &&
    d.state !== "first" &&
    !(d.state === "failed" && d.run.lastAt === null);
  return (
    <div className="cp" data-coach-page="" data-state={d.state}>
      <h2>{t("co.pg.h")}</h2>
      <p className="cp-sub">{t("co.pg.sub")}</p>
      <RunLine d={d} o={o} />
      {list && o.tabs && (
        <Views o={o} view={view} count={d.worth.length} choose={choose} />
      )}
      {list && view === "measures" && (
        <MeasuresView t={t} day={o.day} load={o.measures} />
      )}
      {list && view === "findings" && (
        <>
          {d.worth.length ? (
            <Section part="worth" head={t("co.pg.worth")} n={d.worth.length}>
              <ul>
                {d.worth.map((f) => (
                  <Finding key={f.id} f={f} o={o} />
                ))}
              </ul>
            </Section>
          ) : (
            <p className="cp-clear" data-note="none-worth">
              {t("co.pg.noworth")}
            </p>
          )}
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
            <Section part="earlier" head={t("co.pg.earlier")}>
              <ul>
                {d.earlier.map((f) => (
                  <li key={f.id} className="cp-early" data-finding={f.id}>
                    <b>{f.agent}</b> {changeText(o, f.kind, f.improved, true)}
                  </li>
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
  if (!document.querySelector('link[href="/kit/tabs.css"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/kit/tabs.css";
    document.head.append(link);
  }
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
