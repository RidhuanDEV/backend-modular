import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from "@angular/core";
import { injectForm, injectStore, TanStackField } from "@tanstack/angular-form";
import { injectQuery } from "@tanstack/angular-query";
import { injectAction } from "@/app/queries";
import { injectServices } from "@/app/services";
import { Dialog } from "@/components/ui/dialog";
import { Form, settled, validation } from "@/components/ui/form";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { userChanges, type User, type UserChanges } from "@/core/api/schemas";

@Component({
  selector: "app-edit-user",
  imports: [Dialog, Form, SelectField, TanStackField, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [heading]="'Edit ' + user().email" (dismiss)="closed.emit()">
      <app-form
        label="Save"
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
          [defaultValue]="user().email"
          name="email"
          #email="field"
          [field]="email.api"
        />
        <app-select-field
          label="Role"
          placeholder="Choose a role"
          [options]="options()"
          [tanstackField]="form"
          [defaultValue]="user().roleId"
          name="roleId"
          #role="field"
          [field]="role.api"
        />
      </app-form>
    </app-dialog>
  `,
})
export class EditUser {
  readonly user = input.required<User>();
  readonly canChooseRole = input.required<boolean>();
  readonly closed = output();
  private readonly services = injectServices();
  protected readonly action = injectAction(endpoints.users.update);
  private readonly roles = injectQuery(() => ({
    ...listAll(this.services.api, endpoints.roles.list),
    enabled: this.canChooseRole(),
  }));
  protected readonly options = computed(
    () => this.roles.data() ?? [this.user().role],
  );
  protected readonly form = injectForm({
    defaultValues: { email: "", roleId: "" },
    validationLogic: validation,
    validators: { onDynamic: userChanges },
    onSubmit: ({ value }) => settled(this.save(value)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly submit = () => this.form.handleSubmit();

  private async save(body: UserChanges): Promise<void> {
    await this.action.mutateAsync({ params: { id: this.user().id }, body });
    this.services.notices.success(`Saved ${body.email}.`);
    this.closed.emit();
  }
}
