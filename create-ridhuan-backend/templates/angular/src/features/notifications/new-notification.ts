import { ChangeDetectionStrategy, Component, output } from "@angular/core";
import { injectForm, injectStore, TanStackField } from "@tanstack/angular-form";
import { injectMutation } from "@tanstack/angular-query";
import { injectServices } from "@/app/services";
import { Dialog } from "@/components/ui/dialog";
import { Form, settled, validation } from "@/components/ui/form";
import { TextArea } from "@/components/ui/text-area";
import { TextField } from "@/components/ui/text-field";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import {
  draftNotification,
  sendNotification,
  type DraftNotification,
} from "@/core/recipients";

@Component({
  selector: "app-new-notification",
  imports: [Dialog, Form, TanStackField, TextArea, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog heading="Write notification" (dismiss)="closed.emit()">
      <app-form
        label="Send"
        [submitForm]="submit"
        [busy]="busy()"
        [failure]="send.error()"
        [cancellable]="true"
        (dismiss)="closed.emit()"
      >
        <app-text-field
          label="Recipient email"
          type="email"
          [tanstackField]="form"
          name="email"
          #email="field"
          [field]="email.api"
        />
        <app-text-field
          label="Title"
          [tanstackField]="form"
          name="title"
          #subject="field"
          [field]="subject.api"
        />
        <app-text-area
          label="Message"
          [tanstackField]="form"
          name="body"
          #body="field"
          [field]="body.api"
        />
      </app-form>
    </app-dialog>
  `,
})
export class NewNotification {
  readonly closed = output();
  private readonly services = injectServices();
  protected readonly send = injectMutation(() => ({
    mutationFn: (draft: DraftNotification) =>
      sendNotification(this.services.api, draft),
    onSuccess: () =>
      refreshAfter(this.services.queryClient, endpoints.notifications.send),
  }));
  protected readonly form = injectForm({
    defaultValues: { email: "", title: "", body: "" },
    validationLogic: validation,
    validators: { onDynamic: draftNotification },
    onSubmit: ({ value }) => settled(this.save(value)),
  });
  protected readonly busy = injectStore(
    this.form,
    (state) => state.isSubmitting,
  );
  protected readonly submit = () => this.form.handleSubmit();

  private async save(draft: DraftNotification): Promise<void> {
    await this.send.mutateAsync(draft);
    this.services.notices.success(`Sent to ${draft.email.trim()}.`);
    this.closed.emit();
  }
}
