import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type Values = Record<string, unknown>;

export interface Draft {
  values: Values;
  set: (id: string, value: unknown) => void;
  changed: readonly string[];
}

export interface SettingsPanelWords {
  save: string;
  cancel: string;
  saving: string;
  saved: string;
  failed: string;
}

export interface SettingsPanelProps {
  initial: Values;
  save: (changes: { id: string; value: unknown }[]) => Promise<void>;
  words: SettingsPanelWords;
  onDirtyChange?: (dirty: boolean) => void;
  children: (draft: Draft) => ReactNode;
}

type State = "idle" | "saving" | "saved" | "error";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function SettingsPanel({
  initial,
  save,
  words,
  onDirtyChange,
  children,
}: SettingsPanelProps) {
  const [values, setValues] = useState<Values>(initial);
  const [base, setBase] = useState<Values>(initial);
  const [state, setState] = useState<State>("idle");
  const seen = useRef(initial);

  useEffect(() => {
    if (seen.current === initial) return;
    seen.current = initial;
    setBase(initial);
    setValues((now) => {
      const next: Values = { ...initial };
      for (const id of Object.keys(now))
        if (!same(now[id], base[id])) next[id] = now[id];
      return next;
    });
  }, [initial, base]);

  const changed = useMemo(
    () => Object.keys(values).filter((id) => !same(values[id], base[id])),
    [values, base],
  );
  const dirty = changed.length > 0;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const set = useCallback((id: string, value: unknown) => {
    setState("idle");
    setValues((v) => ({ ...v, [id]: value }));
  }, []);

  const onSave = async () => {
    setState("saving");
    try {
      await save(changed.map((id) => ({ id, value: values[id] })));
      setBase(values);
      setState("saved");
    } catch {
      setState("error");
    }
  };

  const onCancel = () => {
    setValues(base);
    setState("idle");
  };

  return (
    <form
      className="den-settings-panel"
      data-dirty={dirty ? "" : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && state !== "saving") void onSave();
      }}
    >
      {children({ values, set, changed })}
      <div className="den-settings-foot">
        <span
          className="dn-k-state"
          role="status"
          aria-live="polite"
          data-state={state}
        >
          {state === "saving"
            ? words.saving
            : state === "saved"
              ? words.saved
              : state === "error"
                ? words.failed
                : ""}
        </span>
        <button
          type="button"
          className="den-btn"
          disabled={!dirty || state === "saving"}
          onClick={onCancel}
          data-act="cancel"
        >
          {words.cancel}
        </button>
        <button
          type="submit"
          className="den-btn primary"
          disabled={!dirty || state === "saving"}
          data-act="save"
        >
          {words.save}
        </button>
      </div>
    </form>
  );
}
