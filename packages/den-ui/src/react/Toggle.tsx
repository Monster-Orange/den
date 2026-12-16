import { useId, type ReactNode } from "react";

export interface ToggleProps {
  id?: string;
  label: ReactNode;
  help?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean, el: HTMLInputElement) => void;
}

export function Toggle({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: ToggleProps) {
  const auto = useId();
  const key = id ?? `den-sw-${auto}`;
  return (
    <label
      className="den-switch"
      htmlFor={key}
      data-disabled={disabled ? "" : undefined}
    >
      <span className="den-switch-text">
        <span className="den-switch-label" id={`${key}-label`}>
          {label}
        </span>
        {help ? (
          <span className="den-switch-help" id={`${key}-help`}>
            {help}
          </span>
        ) : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="den-switch-input"
        id={key}
        aria-labelledby={`${key}-label`}
        aria-describedby={help ? `${key}-help` : undefined}
        key={String(checked)}
        defaultChecked={checked}
        disabled={disabled}
        data-den-switch=""
        onChange={(e) => onChange(e.target.checked, e.target)}
      />
    </label>
  );
}
