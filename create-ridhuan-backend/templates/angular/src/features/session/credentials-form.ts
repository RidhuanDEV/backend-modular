import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { injectForm, injectStore, TanStackField } from "@tanstack/angular-form";
import { injectMutation } from "@tanstack/angular-query";
import { Form, settled, validation } from "@/components/ui/form";
import { TextField } from "@/components/ui/text-field";
import type {
  credentials,
  Credentials,
  registration,
} from "@/core/api/schemas";

/** Signing in and registering ask for the same fields under different rules. */
@Component({
  selector: "app-credentials-form",
  imports: [Form, TanStackField, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-form
      [label]="label()"
      [submitForm]="submit"
      [busy]="busy()"
      [failure]="mutation.error()"
    >
      <app-text-field
        label="Email"
        type="email"
        autocomplete="username"
        [tanstackField]="form"
        name="email"
        #email="field"
        [field]="email.api"
      />
      <app-text-field
        label="Password"
        type="password"
        [autocomplete]="autocomplete()"
        [hint]="hint()"
        [tanstackField]="form"
        name="password"
        #password="field"
        [field]="password.api"
      />
    </app-form>
  `,
})
export class CredentialsForm {
  readonly label = input.required<string>();
  readonly schema = input.required<typeof credentials | typeof registration>();
  readonly autocomplete = input.required<"current-password" | "new-password">();
  readonly hint = input<string>();
  readonly send = input.required<(value: Credentials) => Promise<void>>();

  protected readonly mutation = injectMutation(() => ({
    mutationFn: (value: Credentials) => this.send()(value),
  }));
  protected readonly form = injectForm({
    defaultValues: { email: "", password: "" },
    validationLogic: validation,
    validators: {
      onDynamic: ({ formApi }) => formApi.parseValuesWithSchema(this.schema()),
    },
    onSubmit: ({ value }) => settled(this.mutation.mutateAsync(value)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly submit = () => this.form.handleSubmit();
}
