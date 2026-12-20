import { useId, type ComponentPropsWithRef, type ReactNode } from "react";

interface FieldProps {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  onValueChange: (value: string) => void;
}

type Native<Tag extends "input" | "select" | "textarea"> = Omit<
  ComponentPropsWithRef<Tag>,
  "id" | "className" | "onChange"
>;

function useField({ label, error, hint }: Omit<FieldProps, "onValueChange">) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const control = {
    id,
    className: "input",
    "aria-invalid": error !== undefined,
    "aria-describedby": note === undefined ? undefined : noteId,
  };
  const frame = (children: ReactNode) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {note !== undefined && (
        <p id={noteId} className={error ? "field-error" : "field-hint"}>
          {note}
        </p>
      )}
    </div>
  );
  return { control, frame };
}

export function TextField({
  label,
  error,
  hint,
  onValueChange,
  ...rest
}: FieldProps & Native<"input">) {
  const { control, frame } = useField({ label, error, hint });
  return frame(
    <input
      {...rest}
      {...control}
      onChange={(event) => {
        onValueChange(event.target.value);
      }}
    />,
  );
}

export function TextArea({
  label,
  error,
  hint,
  onValueChange,
  ...rest
}: FieldProps & Native<"textarea">) {
  const { control, frame } = useField({ label, error, hint });
  return frame(
    <textarea
      {...rest}
      {...control}
      onChange={(event) => {
        onValueChange(event.target.value);
      }}
    />,
  );
}

export interface Option {
  readonly id: string;
  readonly name: string;
}

export function SelectField({
  label,
  error,
  hint,
  onValueChange,
  options,
  placeholder,
  ...rest
}: FieldProps &
  Native<"select"> & { options: readonly Option[]; placeholder: string }) {
  const { control, frame } = useField({ label, error, hint });
  return frame(
    <select
      {...rest}
      {...control}
      onChange={(event) => {
        onValueChange(event.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </select>,
  );
}

interface ChoiceListProps {
  label: string;
  options: readonly Option[];
  selected: readonly string[];
  error?: string | undefined;
  onSelectedChange: (selected: string[]) => void;
}

export function ChoiceList({
  label,
  options,
  selected,
  error,
  onSelectedChange,
}: ChoiceListProps) {
  const errorId = useId();
  return (
    <fieldset
      className="choices"
      aria-describedby={error === undefined ? undefined : errorId}
    >
      <legend>{label}</legend>
      {options.map(({ id, name }) => (
        <label key={id} className="choice">
          <input
            type="checkbox"
            checked={selected.includes(id)}
            onChange={(event) => {
              const others = selected.filter((item) => item !== id);
              onSelectedChange(event.target.checked ? [...others, id] : others);
            }}
          />
          {name}
        </label>
      ))}
      {error !== undefined && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
