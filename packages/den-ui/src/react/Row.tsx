import { Fragment, type ReactNode } from "react";
import { formatTime, formatTitle, type TimeOptions } from "../time.js";
import { kitT } from "../strings.js";

export interface RowData {
  kind: string;
  id: string;
  label?: string;
  help?: string;
  checked?: boolean;
  value?: string | number;
  type?: string;
  min?: number;
  max?: number;
  step?: number;
  name?: string;
  readOnly?: boolean;
  instant?: boolean;
  style?: string;
  options?: { value: string; label: string; hint?: string }[];
  who?: unknown[];
  last?: { at?: string; by?: string; you?: boolean } | null;
  now?: Date | string | number;
  zone?: string;
  lang?: string;
  form?: unknown;
  refresh?: unknown;
  attrs?: Record<string, unknown>;
  error?: unknown;
  required?: boolean;
  multiline?: boolean;
  code?: unknown;
  maxLength?: number;
  unit?: string;
  preview?: unknown;
  source?: string;
  placeholder?: string;
  mono?: boolean;
  save?: unknown;
}

const MARK = "\u0000t\u0000";

function joinWho(lang: string, who: string[]): string {
  try {
    return new Intl.ListFormat(lang || "en", {
      style: "long",
      type: "conjunction",
    }).format(who);
  } catch {
    return who.join(", ");
  }
}

function Sentence({
  lang,
  keyName,
  vars,
  time,
}: {
  lang: string;
  keyName: string;
  vars: Record<string, string>;
  time: ReactNode;
}) {
  const [before, after] = kitT(lang, keyName, { ...vars, time: MARK }).split(
    MARK,
  );
  return (
    <>
      {before}
      {time}
      {after ?? ""}
    </>
  );
}

function When({ row, lang }: { row: RowData; lang: string }) {
  const at = row.last?.at;
  const opts: TimeOptions = {
    style: "relative",
    locale: lang,
    now: row.now,
    zone: row.zone,
  };
  const text = at ? formatTime(at, opts) : "";
  if (!at || !text) return <>{kitT(lang, "kit.setrow.never")}</>;
  const you = Boolean(row.last?.you);
  const now = row.now ? new Date(row.now) : new Date();
  if (you && Math.abs(now.getTime() - new Date(at).getTime()) < 45_000)
    return (
      <time
        dateTime={new Date(at).toISOString()}
        title={formatTitle(at, opts)}
      >
        {kitT(lang, "kit.setrow.lastyounow")}
      </time>
    );
  return (
    <Sentence
      lang={lang}
      keyName={you ? "kit.setrow.lastyou" : "kit.setrow.last"}
      vars={{ who: row.last?.by ?? "" }}
      time={
        <time
          dateTime={new Date(at).toISOString()}
          title={formatTitle(at, opts)}
          data-den-time="relative"
        >
          {text}
        </time>
      }
    />
  );
}

export const metaIdOf = (row: RowData): string => `${row.id}-meta`;

export const hasMeta = (row: RowData): boolean =>
  Boolean((row.readOnly && row.who) || row.last !== undefined);

export function RowMeta({
  row,
  lang,
  as = "p",
  id,
}: {
  row: RowData;
  lang: string;
  as?: "p" | "span";
  id?: string;
}) {
  if (!hasMeta(row)) return null;
  const parts: ReactNode[] = [];
  if (row.readOnly && row.who) {
    const names = row.who.filter((w) => w != null && w !== "").map(String);
    parts.push(
      names.length
        ? kitT(lang, "kit.setrow.who", { who: joinWho(lang, names) })
        : kitT(lang, "kit.setrow.nobody"),
    );
  }
  if (row.last !== undefined)
    parts.push(<When key="w" row={row} lang={lang} />);
  const body = parts.map((p, i) => (
    <Fragment key={i}>
      {i ? " · " : ""}
      {p}
    </Fragment>
  ));
  const Tag = as;
  return (
    <Tag className="den-setrow-meta" id={id ?? metaIdOf(row)}>
      {body}
    </Tag>
  );
}

export interface SettingRowProps {
  row: RowData;
  className?: string;
  tag?: ReactNode;
  changed?: "" | "error";
  children: ReactNode;
}

const ATTR = /^(data|aria)-[a-z0-9-]+$/;

export const extraAttrs = (
  attrs: Record<string, unknown> | undefined,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(attrs ?? {})
      .filter(([k, v]) => ATTR.test(k) && v != null && v !== false)
      .map(([k, v]) => [k, v === true ? "" : String(v)]),
  );

export function SettingRow({
  row,
  className = "",
  tag,
  changed,
  children,
}: SettingRowProps) {
  const grouped = row.kind !== "toggle" && hasMeta(row);
  return (
    <div
      className={`dn-k dn-k-${row.kind}${className}`}
      data-dn-row={row.kind}
      data-entry={row.id}
      role={grouped ? "group" : undefined}
      aria-label={grouped && row.label ? row.label : undefined}
      aria-describedby={grouped ? metaIdOf(row) : undefined}
      data-dn-changed={changed}
      {...extraAttrs(row.attrs)}
    >
      {children}
      {tag}
    </div>
  );
}
