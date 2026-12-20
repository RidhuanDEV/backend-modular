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
import { QueryState } from "@/components/query-state";
import { ChoiceList } from "@/components/ui/choice-list";
import { Dialog } from "@/components/ui/dialog";
import { Form, settled, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { roleGrants, type Role } from "@/core/api/schemas";

const noIds: string[] = [];

@Component({
  selector: "app-grants-dialog",
  imports: [ChoiceList, Dialog, Form, QueryState, TanStackField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog
      [heading]="'Permissions of ' + role().name"
      (dismiss)="closed.emit()"
    >
      @if (permissions.data(); as options) {
        <app-form
          label="Save"
          [submitForm]="submit"
          [busy]="busy()"
          [failure]="action.error()"
          [cancellable]="true"
          (dismiss)="closed.emit()"
        >
          <app-choice-list
            label="This role can"
            [options]="options"
            [tanstackField]="form"
            [defaultValue]="granted()"
            name="permissionIds"
            #grants="field"
            [field]="grants.api"
          />
        </app-form>
      } @else {
        <app-query-state [query]="permissions" loading="Loading permissions" />
      }
    </app-dialog>
  `,
})
export class GrantsDialog {
  readonly role = input.required<Role>();
  readonly closed = output();
  private readonly services = injectServices();
  protected readonly action = injectAction(endpoints.roles.grant);
  protected readonly permissions = injectQuery(() =>
    listAll(this.services.api, endpoints.permissions.list),
  );
  protected readonly granted = computed(() =>
    this.role().permissions.map((permission) => permission.id),
  );
  protected readonly form = injectForm({
    defaultValues: { permissionIds: noIds },
    validationLogic: validation,
    validators: { onDynamic: roleGrants },
    onSubmit: ({ value }) => settled(this.save(value.permissionIds)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly submit = () => this.form.handleSubmit();

  private async save(permissionIds: string[]): Promise<void> {
    const { id, name } = this.role();
    await this.action.mutateAsync({ params: { id }, body: { permissionIds } });
    this.services.notices.success(`Saved the permissions of ${name}.`);
    this.closed.emit();
  }
}
