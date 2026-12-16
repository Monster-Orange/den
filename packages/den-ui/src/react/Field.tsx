import { useId, type ReactNode } from "react";

export interface FieldProps {
  id?: string;
  label: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  children: (a: {
    id: string;
    describedBy: string | undefined;
    invalid: boolean;
  }) => ReactNode;
}

export function Field({ id, label, help, error, children }: FieldProps) {
  const auto = useId();
  const key = id ?? `den-fld-${auto}`;
  const inId = `${key}-in`;
  const describedBy =
    [help && `${key}-help`, error && `${key}-err`].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="den-setfield" id={key}>
      <label className="den-setfield-l" htmlFor={inId}>
        {label}
      </label>
      {children({ id: inId, describedBy, invalid: Boolean(error) })}
      {help ? (
        <p className="den-setrow-help" id={`${key}-help`}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p className="den-setrow-err" id={`${key}-err`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
