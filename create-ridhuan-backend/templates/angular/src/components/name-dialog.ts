import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from "@angular/core";
import { injectForm, injectStore, TanStackField } from "@tanstack/angular-form";
import { injectServices } from "@/app/services";
import { Dialog } from "@/components/ui/dialog";
import { Form, settled, validation } from "@/components/ui/form";
import { TextField } from "@/components/ui/text-field";
import type { NameInput, permissionName, roleName } from "@/core/api/schemas";

/** Creates or renames anything that only has a name. */
@Component({
  selector: "app-name-dialog",
  imports: [Dialog, Form, TanStackField, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [heading]="heading()" (dismiss)="closed.emit()">
      <app-form
        [label]="submit()"
        [submitForm]="send"
        [busy]="busy()"
        [failure]="failure()"
        [cancellable]="true"
        (dismiss)="closed.emit()"
      >
        <app-text-field
          label="Name"
          [hint]="hint()"
          [tanstackField]="form"
          [defaultValue]="initial()"
          name="name"
          #name="field"
          [field]="name.api"
        />
      </app-form>
    </app-dialog>
  `,
})
export class NameDialog {
  readonly heading = input.required<string>();
  readonly submit = input.required<string>();
  readonly schema = input.required<typeof roleName | typeof permissionName>();
  readonly initial = input("");
  readonly hint = input<string>();
  readonly failure = input.required<Error | null>();
  readonly save = input.required<(body: NameInput) => Promise<unknown>>();
  readonly closed = output();
  private readonly notices = injectServices().notices;

  protected readonly form = injectForm({
    defaultValues: { name: "" },
    validationLogic: validation,
    validators: {
      onDynamic: ({ formApi }) => formApi.parseValuesWithSchema(this.schema()),
    },
    onSubmit: ({ value }) => settled(this.saveAndClose(value)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly send = () => this.form.handleSubmit();

  private async saveAndClose(body: NameInput): Promise<void> {
    await this.save()(body);
    this.notices.success(`Saved ${body.name.trim()}.`);
    this.closed.emit();
  }
}
