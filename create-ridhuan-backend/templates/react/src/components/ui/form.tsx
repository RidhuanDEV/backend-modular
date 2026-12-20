import {
  createFormHook,
  createFormHookContexts,
  revalidateLogic,
} from "@tanstack/react-form";
import { useRef, type ReactNode } from "react";
import { describeError } from "@/core/api/errors";
import { Button } from "./button";
import { Message } from "./feedback";
import {
  ChoiceList,
  SelectField,
  TextArea,
  TextField,
  type Option,
} from "./fields";

const { fieldContext, formContext, useFieldContext, useFormContext } =
  createFormHookContexts();

/** Validates on submit, then again on every change until the form is valid. */
export const validation = revalidateLogic();

/** Keeps the form busy until a write ends. The mutation itself holds the error. */
export async function settled(write: Promise<unknown>): Promise<void> {
  await Promise.allSettled([write]);
}

function firstMessage(errors: readonly unknown[]): string | undefined {
  for (const error of errors) {
    if (typeof error === "object" && error !== null && "message" in error) {
      return String(error.message);
    }
  }
  return undefined;
}

function useTextField() {
  const field = useFieldContext<string>();
  return {
    name: field.name,
    value: field.state.value,
    error: firstMessage(field.state.meta.errors),
    onBlur: field.handleBlur,
    onValueChange: field.handleChange,
  };
}

interface TextProps {
  label: string;
  hint?: string | undefined;
  type?: "text" | "email" | "password" | "search";
  autoComplete?: string;
}

function Text(props: TextProps) {
  return <TextField {...props} {...useTextField()} />;
}

function LongText(props: { label: string }) {
  return <TextArea {...props} {...useTextField()} />;
}

interface SelectProps {
  label: string;
  placeholder: string;
  options: readonly Option[];
}

function Select(props: SelectProps) {
  return <SelectField {...props} {...useTextField()} />;
}

function Choices(props: { label: string; options: readonly Option[] }) {
  const field = useFieldContext<string[]>();
  return (
    <ChoiceList
      {...props}
      selected={field.state.value}
      error={firstMessage(field.state.meta.errors)}
      onSelectedChange={field.handleChange}
    />
  );
}

interface FrameProps {
  submit: string;
  failure: Error | null;
  onCancel?: () => void;
  children: ReactNode;
}

/** The form element, its failure message and its buttons. */
function Frame({ submit, failure, onCancel, children }: FrameProps) {
  const form = useFormContext();
  const ref = useRef<HTMLFormElement>(null);

  async function send(): Promise<void> {
    await form.handleSubmit();
    ref.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }

  return (
    <form
      ref={ref}
      className="stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {children}
      {failure !== null && (
        <Message tone="danger">{describeError(failure)}</Message>
      )}
      <div className="actions">
        {onCancel !== undefined && (
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {submit}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

export const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { Text, LongText, Select, Choices },
  formComponents: { Frame },
});
