import { Directive, inject, Injectable, input } from "@angular/core";

/** The parts of a TanStack field that the controls use. */
export interface FieldModel<Value> {
  readonly name: string;
  readonly state: {
    readonly value: Value;
    readonly meta: { readonly errors: readonly unknown[] };
  };
  handleBlur(): void;
  handleChange(value: Value): void;
}

@Injectable({ providedIn: "root" })
class FieldIds {
  private last = 0;

  next(): string {
    this.last += 1;
    return `field-${this.last}`;
  }
}

/**
 * Put a control on the same element as `[tanstackField]`. That directive marks
 * the control for checking whenever the field changes, so reading `state` in
 * the template stays up to date.
 */
@Directive()
export abstract class FieldControl<Value> {
  readonly label = input.required<string>();
  readonly field = input.required<FieldModel<Value>>();
  protected readonly id = inject(FieldIds).next();

  protected get error(): string | undefined {
    for (const error of this.field().state.meta.errors) {
      if (typeof error === "object" && error !== null && "message" in error) {
        return String(error.message);
      }
    }
    return undefined;
  }
}

export interface Option {
  readonly id: string;
  readonly name: string;
}
