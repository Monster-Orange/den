import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { buttonClass } from "../../../../packages/den-ui/src/button.js";
import {
  duration,
  firstWeek,
  stepWeek,
  summarize,
  tokenCount,
  type MeasureRow,
  type Summary,
} from "../../../coach/measures/sum.js";
import type { Measures } from "../../../coach/measures/types.js";

export interface MeasuresPayload {
  ok: true;
  thisWeek: string;
  weeks: Measures["weeks"];
}

type T = (key: string, vars?: Record<string, unknown>) => string;

interface Picked {
  week: string;
  project: string;
  agent: string;
}

const fromAddress = (): Picked => {
  const q = new URLSearchParams(location.search);
  return {
    week: q.get("week") ?? "",
    project: q.get("project") ?? "",
    agent: q.get("agent") ?? "",
  };
};

export function toAddress(values: Record<string, string>): void {
  const u = new URL(location.href);
  for (const [k, v] of Object.entries(values))
    if (v) u.searchParams.set(k, v);
    else u.searchParams.delete(k);
  history.replaceState(history.state, "", u);
}

type Day = (iso: string, zone?: string) => string;

const range = (day: Day, week: string): string => {
  const at = (offset: number) => {
    const d = new Date(`${week}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return day(d.toISOString(), "UTC");
  };
  return `${at(0)} – ${at(6)}`;
};

interface Measure {
  key: string;
  read: (s: Summary) => string | undefined;
  note?: (t: T, s: Summary) => string;
}

const count = (k: "input" | "output" | "cacheRead" | "cacheWrite") => ({
  key: k,
  read: (s: Summary) => (s.tokens ? tokenCount(s.tokens[k]) : undefined),
});

const TOKENS: Measure[] = [
  count("input"),
  count("output"),
  {
    key: "hit",
    read: (s) =>
      s.hit === undefined ? undefined : `${Math.round(s.hit * 100)}%`,
  },
  count("cacheRead"),
  count("cacheWrite"),
];

const RELEASES: Measure[] = [
  {
    key: "freq",
    read: (s) => (s.releases ? String(s.releases.count) : undefined),
  },
  {
    key: "lead",
    read: (s) =>
      s.releases?.lead === undefined ? undefined : duration(s.releases.lead),
  },
  { key: "fail", read: () => undefined },
  { key: "fix", read: () => undefined },
];

const GITHUB_SETTINGS = "/?settings=server.github_watch_interval";
const IDLE_SETTING = "/?settings=agents.coach_idle_minutes";

function Releases({
  t,
  now,
  before,
  idleMinutes,
  agent,
  clearAgent,
}: {
  t: T;
  now: Summary;
  before: Summary | null;
  idleMinutes: number;
  agent: string;
  clearAgent: () => void;
}) {
  const note = (code: string, body: React.ReactNode) => (
    <section className="cp-s">
      <h3>{t("co.ms.releases")}</h3>
      <div className="cp-clear" data-releases={code}>
        {body}
      </div>
    </section>
  );
  if (agent)
    return note(
      "agent",
      <>
        <p>{t("co.ms.releases.agent")}</p>
        <button type="button" className={buttonClass()} onClick={clearAgent}>
          {t("co.ms.releases.project")}
        </button>
      </>,
    );
  const why = now.releasesFailed;
  if (why)
    return note(
      why,
      <p>
        {t("co.ms.none")}. {t(`co.ms.releases.${why}`)}{" "}
        {(why === "signin" || why === "access") && (
          <a className="co-link" href={GITHUB_SETTINGS}>
            {t("co.ms.releases.settings")}
          </a>
        )}
      </p>,
    );
  if (!now.releases?.count)
    return note(
      now.releases ? "empty" : "uncounted",
      <p>
        {t("co.ms.none")}.{" "}
        {t(`co.ms.releases.${now.releases ? "empty" : "uncounted"}`)}
      </p>,
    );
  return (
    <Cards
      t={t}
      head="co.ms.releases"
      sub="co.ms.releases.sub"
      measures={RELEASES}
      now={now}
      before={before}
      idleMinutes={idleMinutes}
    />
  );
}

const WAITING: Measure[] = [
  {
    key: "person",
    read: (s) => (s.person ? duration(s.person.ms) : undefined),
    note: (t, s) => t("co.ms.person.n", { n: s.person!.count }),
  },
  { key: "queue", read: (s) => (s.queue ? duration(s.queue.ms) : undefined) },
  {
    key: "idle",
    read: (s) => (s.idle === undefined ? undefined : duration(s.idle)),
  },
];

function Cards({
  t,
  head,
  sub,
  measures,
  now,
  before,
  idleMinutes,
}: {
  t: T;
  head: string;
  sub?: string;
  measures: Measure[];
  now: Summary;
  before: Summary | null;
  idleMinutes: number;
}) {
  return (
    <section className="cp-s">
      <h3>{t(head)}</h3>
      {sub && <p className="cp-sub">{t(sub)}</p>}
      <dl className="cp-ms">
        {measures.map((m) => {
          const value = m.read(now);
          const was = before ? m.read(before) : undefined;
          return (
            <div
              key={m.key}
              data-measure={m.key}
              data-none={value === undefined ? "" : undefined}
            >
              <dt>{t(`co.ms.${m.key}`)}</dt>
              {value === undefined ? (
                <>
                  <dd>
                    <b>{t("co.ms.none")}</b>
                  </dd>
                  <dd>{t(`co.ms.none.${m.key}`)}</dd>
                </>
              ) : (
                <>
                  <dd>
                    <b data-value="">{value}</b>
                  </dd>
                  {was !== undefined ? (
                    <dd data-before="">{t("co.ms.before", { value: was })}</dd>
                  ) : (
                    m.key === "lead" &&
                    before && (
                      <dd data-before="none">
                        {t("co.ms.before", { value: t("co.ms.before.none") })}
                      </dd>
                    )
                  )}
                  {m.note && <dd>{m.note(t, now)}</dd>}
                  {m.key === "idle" && (
                    <dd>
                      {t("co.ms.idle.n", { n: idleMinutes })}{" "}
                      <a className="co-link" href={IDLE_SETTING}>
                        {t("co.ms.idle.change")}
                      </a>
                    </dd>
                  )}
                </>
              )}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

const COLUMNS: { key: string; read: (r: MeasureRow) => string | undefined }[] =
  [
    {
      key: "all",
      read: ({ tokens: k }) =>
        k
          ? tokenCount(k.input + k.output + k.cacheRead + k.cacheWrite)
          : undefined,
    },
    { key: "hit", read: TOKENS[2]!.read },
    ...WAITING.map((m) => ({ key: m.key, read: m.read })),
  ];

function ByAgent({
  t,
  rows,
  pick,
}: {
  t: T;
  rows: MeasureRow[];
  pick: (agent: string) => void;
}) {
  return (
    <section className="cp-s">
      <h3>{t("co.ms.byAgent")}</h3>
      <p className="cp-sub">{t("co.ms.byAgent.sub")}</p>
      <table className="cp-t">
        <thead>
          <tr>
            <th>{t("co.ms.agent")}</th>
            {COLUMNS.map((c) => (
              <th key={c.key}>{t(`co.ms.${c.key}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.agent} data-row={r.agent}>
              <th scope="row">
                <button type="button" onClick={() => pick(r.agent)}>
                  {r.agent}
                </button>
                <small>{r.project}</small>
              </th>
              {COLUMNS.map((c) => (
                <td key={c.key} data-label={t(`co.ms.${c.key}`)}>
                  {c.read(r) ?? "–"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Pickers({
  t,
  day,
  week,
  thisWeek,
  picked,
  projects,
  agents,
  set,
  pickAgent,
}: {
  t: T;
  day: Day;
  week: string;
  thisWeek: string;
  picked: Picked;
  projects: string[];
  agents: string[];
  set: (next: Partial<Picked>) => void;
  pickAgent: (agent: string) => void;
}) {
  const options = (values: string[], chosen: string, all: string) => (
    <>
      <option value="">{t(all)}</option>
      {[...new Set([...values, ...(chosen ? [chosen] : [])])].map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </>
  );
  return (
    <div className="cp-pick">
      <button
        type="button"
        className={buttonClass()}
        data-week-step="-1"
        aria-label={t("co.ms.week.earlier")}
        onClick={() => set({ week: stepWeek(week, -1) })}
      >
        ‹
      </button>
      <b data-week-range="">{range(day, week)}</b>
      <button
        type="button"
        className={buttonClass()}
        data-week-step="1"
        aria-label={t("co.ms.week.later")}
        disabled={week >= thisWeek}
        onClick={() => set({ week: stepWeek(week, 1) })}
      >
        ›
      </button>
      <label>
        {t("co.ms.project")}
        <select
          data-pick="project"
          value={picked.project}
          onChange={(e) => set({ project: e.target.value, agent: "" })}
        >
          {options(projects, picked.project, "co.ms.project.all")}
        </select>
      </label>
      <label>
        {t("co.ms.agent")}
        <select
          data-pick="agent"
          value={picked.agent}
          onChange={(e) => pickAgent(e.target.value)}
        >
          {options(agents, picked.agent, "co.ms.agent.all")}
        </select>
      </label>
    </div>
  );
}

export function MeasuresView({
  t,
  day,
  load,
}: {
  t: T;
  day: Day;
  load: () => Promise<MeasuresPayload>;
}) {
  const q = useQuery({ queryKey: ["coach", "measures"], queryFn: load });
  const [picked, setPicked] = useState(fromAddress);
  const d = q.data;
  if (!d) return null;
  const week = picked.week || stepWeek(d.thisWeek, -1);
  const first = firstWeek(d.weeks);
  const set = (next: Partial<Picked>) => {
    const all = { ...picked, ...next };
    setPicked(all);
    toAddress({ ...all });
  };
  const everyone = Object.entries(d.weeks[week]?.agents ?? {});
  const projects = [...new Set(everyone.map(([, a]) => a.project))].sort();
  const agents = everyone
    .filter(([, a]) => !picked.project || a.project === picked.project)
    .map(([id]) => id);
  const pickAgent = (agent: string) =>
    set({
      agent,
      project:
        everyone.find(([id]) => id === agent)?.[1].project ?? picked.project,
    });
  const now = summarize(d.weeks, week, picked);
  const earlier = stepWeek(week, -1);
  const before =
    week < d.thisWeek && d.weeks[earlier]
      ? summarize(d.weeks, earlier, picked)
      : null;
  const cards = {
    t,
    now,
    before,
    idleMinutes: d.weeks[week]?.idleMinutes ?? 0,
  };
  return (
    <div data-measures="" data-week={week}>
      <Pickers
        t={t}
        day={day}
        week={week}
        thisWeek={d.thisWeek}
        picked={picked}
        projects={projects}
        agents={agents}
        set={set}
        pickAgent={pickAgent}
      />
      <p className="cp-sub">
        {week === d.thisWeek && `${t("co.ms.soFar")} `}
        {t("co.ms.local")}
      </p>
      {d.weeks[week] ? (
        <>
          <Releases
            t={t}
            now={now}
            before={before}
            idleMinutes={cards.idleMinutes}
            agent={picked.agent}
            clearAgent={() => set({ agent: "" })}
          />
          <Cards {...cards} head="co.ms.tokens" measures={TOKENS} />
          <Cards {...cards} head="co.ms.waiting" measures={WAITING} />
          {!picked.agent && now.rows.length > 0 && (
            <ByAgent t={t} rows={now.rows} pick={pickAgent} />
          )}
        </>
      ) : (
        <div className="cp-clear" data-note="not-counted">
          <p>{t("co.ms.notCounted")}</p>
          {first && (
            <button
              type="button"
              className={buttonClass()}
              onClick={() => set({ week: first })}
            >
              {t("co.ms.goto", { week: range(day, first) })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
