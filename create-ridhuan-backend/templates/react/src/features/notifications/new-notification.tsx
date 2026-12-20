import { useMutation } from "@tanstack/react-query";
import { useServices } from "@/app/services";
import { Dialog } from "@/components/ui/dialog";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import {
  draftNotification,
  sendNotification,
  type DraftNotification,
} from "@/core/recipients";

export function NewNotification({ onClose }: { onClose: () => void }) {
  const { api, notices, queryClient } = useServices();
  const send = useMutation({
    mutationFn: (draft: DraftNotification) => sendNotification(api, draft),
    onSuccess: () => refreshAfter(queryClient, endpoints.notifications.send),
  });

  async function save(draft: DraftNotification): Promise<void> {
    await send.mutateAsync(draft);
    notices.success(`Sent to ${draft.email.trim()}.`);
    onClose();
  }

  const form = useAppForm({
    defaultValues: { email: "", title: "", body: "" },
    validationLogic: validation,
    validators: { onDynamic: draftNotification },
    onSubmit: ({ value }) => settled(save(value)),
  });

  return (
    <Dialog title="Write notification" onClose={onClose}>
      <form.AppForm>
        <form.Frame submit="Send" failure={send.error} onCancel={onClose}>
          <form.AppField name="email">
            {(field) => (
              <field.Text
                label="Recipient email"
                type="email"
                autoComplete="off"
              />
            )}
          </form.AppField>
          <form.AppField name="title">
            {(field) => <field.Text label="Title" autoComplete="off" />}
          </form.AppField>
          <form.AppField name="body">
            {(field) => <field.LongText label="Message" />}
          </form.AppField>
        </form.Frame>
      </form.AppForm>
    </Dialog>
  );
}
