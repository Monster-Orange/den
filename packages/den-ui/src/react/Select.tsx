import { Field, type FieldProps } from "./Field.js";

export interface SelectProps extends Pick<
  FieldProps,
  "label" | "help" | "error" | "id"
> {
  value: string;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function Select({
  value,
  options,
  disabled,
  onChange,
  ...field
}: SelectProps) {
  return (
    <Field {...field}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          value={value}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
