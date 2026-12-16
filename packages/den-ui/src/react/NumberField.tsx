import { Field, type FieldProps } from "./Field.js";

export interface NumberFieldProps extends Pick<
  FieldProps,
  "label" | "help" | "error" | "id"
> {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function NumberField({
  value,
  min,
  max,
  step,
  disabled,
  onChange,
  ...field
}: NumberFieldProps) {
  return (
    <Field {...field}>
      {({ id, describedBy, invalid }) => (
        <input
          type="number"
          id={id}
          value={Number.isFinite(value) ? value : ""}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
      )}
    </Field>
  );
}
