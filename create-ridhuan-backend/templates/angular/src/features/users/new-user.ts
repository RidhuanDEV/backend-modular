import { ChangeDetectionStrategy, Component, output } from "@angular/core";
import { injectForm, injectStore, TanStackField } from "@tanstack/angular-form";
import { injectQuery } from "@tanstack/angular-query";
import { injectAction } from "@/app/queries";
import { injectServices } from "@/app/services";
import { QueryState } from "@/components/query-state";
import { Dialog } from "@/components/ui/dialog";
import { Form, settled, validation } from "@/components/ui/form";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import {
  LIMITS,
  newUser,
  type NewUser as NewUserInput,
} from "@/core/api/schemas";

@Component({
  selector: "app-new-user",
  imports: [Dialog, Form, QueryState, SelectField, TanStackField, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog heading="Add user" (dismiss)="closed.emit()">
      @if (roles.data(); as options) {
        <app-form
          label="Add user"
          [submitForm]="submit"
          [busy]="busy()"
          [failure]="action.error()"
          [cancellable]="true"
          (dismiss)="closed.emit()"
        >
          <app-text-field
            label="Email"
            type="email"
            [tanstackField]="form"
            name="email"
            #email="field"
            [field]="email.api"
          />
          <app-text-field
            label="Password"
            type="password"
            autocomplete="new-password"
            [hint]="hint"
            [tanstackField]="form"
            name="password"
            #password="field"
            [field]="password.api"
          />
          <app-select-field
            label="Role"
            placeholder="Choose a role"
            [options]="options"
            [tanstackField]="form"
            name="roleId"
            #role="field"
            [field]="role.api"
          />
        </app-form>
      } @else {
        <app-query-state [query]="roles" loading="Loading roles" />
      }
    </app-dialog>
  `,
})
export class NewUser {
  readonly closed = output();
  private readonly services = injectServices();
  protected readonly hint = `At least ${LIMITS.passwordCharacters} characters`;
  protected readonly action = injectAction(endpoints.users.create);
  protected readonly roles = injectQuery(() =>
    listAll(this.services.api, endpoints.roles.list),
  );
  protected readonly form = injectForm({
    defaultValues: { email: "", password: "", roleId: "" },
    validationLogic: validation,
    validators: { onDynamic: newUser },
    onSubmit: ({ value }) => settled(this.save(value)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly submit = () => this.form.handleSubmit();

  private async save(body: NewUserInput): Promise<void> {
    await this.action.mutateAsync({ body });
    this.services.notices.success(`Added ${body.email}.`);
    this.closed.emit();
  }
}
