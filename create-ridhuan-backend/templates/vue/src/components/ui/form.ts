import { revalidateLogic } from "@tanstack/vue-form";

/** Validates on submit, then again on every change until the form is valid. */
export const validation = revalidateLogic();

/** Keeps the form busy until a write ends. The mutation itself holds the error. */
export async function settled(write: Promise<unknown>): Promise<void> {
  await Promise.allSettled([write]);
}

interface FieldState<Value> {
  readonly value: Value;
  readonly meta: { readonly errors: readonly unknown[] };
}
interface Field<Value> {
  readonly name: string;
  handleBlur(): void;
  handleChange(value: NoInfer<Value>): void;
}

/** Connects a TanStack field to any field component of this folder. */
export function bind<Value>(slot: {
  readonly field: Field<Value>;
  readonly state: FieldState<Value>;
}) {
  const { field, state } = slot;
  return {
    name: field.name,
    modelValue: state.value,
    error: firstMessage(state.meta.errors),
    onBlur: () => {
      field.handleBlur();
    },
    "onUpdate:modelValue": (value: Value) => {
      field.handleChange(value);
    },
  };
}

function firstMessage(errors: readonly unknown[]): string | undefined {
  for (const error of errors) {
    if (typeof error === "object" && error !== null && "message" in error) {
      return String(error.message);
    }
  }
  return undefined;
}
