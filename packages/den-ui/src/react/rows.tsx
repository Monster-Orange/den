import { kitT, safeId } from "../strings.js";
import { RowMeta, SettingRow, hasMeta, metaIdOf, type RowData } from "./Row.js";

const SHOWN_RADIOS = 6;

export type Queue = (
  row: HTMLElement,
  id: string,
  value: unknown,
  el: HTMLElement,
) => void;

export const reactable = (r: RowData): boolean => {
  if (r.readOnly || r.form || r.refresh || r.error || r.required) return false;
  if (r.multiline || r.code || r.maxLength != null || r.unit || r.preview)
    return false;
  if (r.source || r.placeholder || r.mono || r.save) return false;
  if (String(r.id).includes("|")) return false;
  if (r.kind === "toggle" || r.kind === "text") return true;
  if (r.kind === "picker")
    return (r.options ?? []).every((o) => !o.hint) && pickerStyle(r) !== "";
  return false;
};

const pickerStyle = (r: RowData): string => {
  const opts = r.options ?? [];
  return (
    r.style ??
    (opts.length <= 4 && opts.every((o) => String(o.label).length <= 12)
      ? "seg"
      : opts.length <= SHOWN_RADIOS
        ? "radio"
        : "select")
  );
};

function ToggleRow({
  row,
  lang,
  queue,
}: {
  row: RowData;
  lang: string;
  queue?: Queue;
}) {
  if (row.instant) {
    const id = `${row.id}-i`;
    const help = row.help ? String(row.help) : "";
    const meta = hasMeta(row);
    const described = [help && `${id}-help`, meta && metaIdOf(row)].filter(
      Boolean,
    );
    return (
      <SettingRow row={row} className=" dn-k-instant">
        <label className="den-switch" htmlFor={id}>
          <span className="den-switch-text">
            <span className="den-switch-label" id={`${id}-label`}>
              {row.label}
            </span>
            {help ? (
              <span className="den-switch-help" id={`${id}-help`}>
                {help}
              </span>
            ) : null}
            <RowMeta row={row} lang={lang} as="span" />
          </span>
          <input
            type="checkbox"
            role="switch"
            className="den-switch-input"
            id={id}
            aria-labelledby={`${id}-label`}
            aria-describedby={
              described.length ? described.join(" ") : undefined
            }
            key={String(Boolean(row.checked))}
            defaultChecked={Boolean(row.checked)}
            data-den-switch=""
          />
        </label>
        <span
          className="dn-k-state"
          role="status"
          aria-live="polite"
          data-lang={lang}
        />
      </SettingRow>
    );
  }
  const id = safeId(row.id);
  const help = row.help ? String(row.help) : "";
  const meta = hasMeta(row);
  const described = [help && `${id}-help`, meta && `${id}-meta`].filter(
    Boolean,
  );
  return (
    <SettingRow row={row}>
      <div className="den-setrow" id={id} data-den-setrow="">
        <label className="den-setrow-l">
          <input
            type="checkbox"
            role="switch"
            className="den-switch-input"
            id={`${id}-cb`}
            name={row.name || id}
            value="on"
            aria-describedby={
              described.length ? described.join(" ") : undefined
            }
            key={String(Boolean(row.checked))}
            defaultChecked={Boolean(row.checked)}
            onChange={(e) =>
              queue?.(
                e.currentTarget.closest("[data-dn-row]") as HTMLElement,
                row.id,
                e.currentTarget.checked,
                e.currentTarget.closest(".den-setrow") as HTMLElement,
              )
            }
          />{" "}
          <span>{row.label}</span>
        </label>
        {help ? (
          <p className="den-setrow-help" id={`${id}-help`}>
            {help}
          </p>
        ) : null}
        <RowMeta row={row} lang={lang} id={`${id}-meta`} />
        <div className="den-setrow-act">
          <button type="button" className="den-btn" data-den-setrow-save="">
            {kitT(lang, "kit.setrow.save")}
          </button>
          <p
            className="den-savestate den-setrow-state"
            id={`${id}-state`}
            data-state="idle"
            role="status"
          />
        </div>
      </div>
    </SettingRow>
  );
}

function TextRow({
  row,
  lang,
  queue,
}: {
  row: RowData;
  lang: string;
  queue?: Queue;
}) {
  if (row.type === "number") return <NumberRow row={row} lang={lang} />;
  const id = safeId(row.id);
  const inId = `${id}-in`;
  const help = row.help ? String(row.help) : "";
  const meta = hasMeta(row);
  const described = `${help ? `${id}-help ` : ""}${meta ? `${id}-meta ` : ""}${id}-err`;
  const value = row.value == null ? "" : String(row.value);
  return (
    <SettingRow row={row}>
      <div className="den-setfield" id={id} data-den-setfield="">
        <label className="den-setfield-l" htmlFor={inId}>
          {row.label}
        </label>
        <input
          type="text"
          id={inId}
          name={row.name ? String(row.name) : id}
          key={value}
          defaultValue={value}
          aria-describedby={described}
          onInput={(e) =>
            queue?.(
              e.currentTarget.closest("[data-dn-row]") as HTMLElement,
              row.id,
              e.currentTarget.value,
              e.currentTarget.closest(".den-setfield") as HTMLElement,
            )
          }
        />
        {help ? (
          <p className="den-setfield-help" id={`${id}-help`}>
            {help}
          </p>
        ) : null}
        <p className="den-setfield-err" id={`${id}-err`} role="alert" hidden />
        <div className="den-setfield-do">
          <RowMeta row={row} lang={lang} id={`${id}-meta`} />
          <button
            type="button"
            className="den-btn primary sm"
            data-den-setfield-save=""
            disabled
          >
            {kitT(lang, "kit.verb.save")}
          </button>
        </div>
      </div>
    </SettingRow>
  );
}

function NumberRow({ row, lang }: { row: RowData; lang: string }) {
  const inId = `${row.id}-i`;
  const value = row.value == null ? "" : String(row.value);
  const helpId = row.help ? `${row.id}-h` : undefined;
  return (
    <SettingRow row={row}>
      <div className="dn-k-f dn-k-f-text">
        <label className="dn-k-l" htmlFor={inId}>
          {row.label}
        </label>
        {row.help ? (
          <span className="dn-k-h" data-dk="help" id={helpId}>
            {row.help}
          </span>
        ) : null}
        <input
          type="number"
          name={row.name ?? row.id}
          id={inId}
          aria-describedby={helpId}
          key={value}
          defaultValue={value}
          min={row.min}
          max={row.max}
          step={row.step}
        />
      </div>
      {hasMeta(row) ? (
        <div className="dn-k-act">
          <RowMeta row={row} lang={lang} />
        </div>
      ) : null}
    </SettingRow>
  );
}

function PickerRow({ row, lang }: { row: RowData; lang: string }) {
  const name = row.name ?? row.id;
  const opts = row.options ?? [];
  const style = pickerStyle(row);
  const current = String(row.value ?? "");
  const helpId = row.help ? `${row.id}-h` : undefined;
  return (
    <SettingRow row={row}>
      <div className="dn-k-f dn-k-f-picker">
        <span className="dn-k-l" id={`${row.id}-l`}>
          {row.label}
        </span>
        {row.help ? (
          <span className="dn-k-h" data-dk="help" id={helpId}>
            {row.help}
          </span>
        ) : null}
        <RowMeta row={row} lang={lang} as="span" />
        {style !== "select" ? (
          <span
            className={`dn-k-opts${style === "seg" ? " dn-k-seg" : ""}`}
            role="radiogroup"
            aria-labelledby={`${row.id}-l`}
            aria-describedby={helpId}
            key={current}
          >
            {opts.map((o) => (
              <label className="dn-k-opt" key={o.value}>
                <input
                  type="radio"
                  name={name}
                  value={o.value}
                  defaultChecked={o.value === current}
                />{" "}
                <span>{o.label}</span>
              </label>
            ))}
          </span>
        ) : (
          <select
            name={name}
            id={`${row.id}-i`}
            aria-labelledby={`${row.id}-l`}
            aria-describedby={helpId}
            key={current}
            defaultValue={current}
          >
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </div>
    </SettingRow>
  );
}

export function SettingRowView({
  row,
  lang,
  queue,
}: {
  row: RowData;
  lang: string;
  queue?: Queue;
}) {
  const r = { ...row, lang: row.lang ?? lang };
  const l = r.lang as string;
  if (r.kind === "toggle") return <ToggleRow row={r} lang={l} queue={queue} />;
  if (r.kind === "picker") return <PickerRow row={r} lang={l} />;
  return <TextRow row={r} lang={l} queue={queue} />;
}
