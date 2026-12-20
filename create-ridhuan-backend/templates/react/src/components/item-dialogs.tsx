import { useServices } from "@/app/services";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { describeError } from "@/core/api/errors";
import type { NameInput, permissionName, roleName } from "@/core/api/schemas";

interface NameDialogProps {
  title: string;
  submit: string;
  schema: typeof roleName | typeof permissionName;
  initial?: string;
  hint?: string;
  failure: Error | null;
  onSave: (body: NameInput) => Promise<unknown>;
  onClose: () => void;
}

/** Creates or renames anything that only has a name. */
export function NameDialog({
  title,
  submit,
  schema,
  initial = "",
  hint,
  failure,
  onSave,
  onClose,
}: NameDialogProps) {
  const { notices } = useServices();

  async function save(body: NameInput): Promise<void> {
    await onSave(body);
    notices.success(`Saved ${body.name.trim()}.`);
    onClose();
  }

  const form = useAppForm({
    defaultValues: { name: initial },
    validationLogic: validation,
    validators: { onDynamic: schema },
    onSubmit: ({ value }) => settled(save(value)),
  });

  return (
    <Dialog title={title} onClose={onClose}>
      <form.AppForm>
        <form.Frame submit={submit} failure={failure} onCancel={onClose}>
          <form.AppField name="name">
            {(field) => (
              <field.Text label="Name" autoComplete="off" hint={hint} />
            )}
          </form.AppField>
        </form.Frame>
      </form.AppForm>
    </Dialog>
  );
}

interface DeleteDialogProps {
  title: string;
  name: string;
  consequence: string;
  pending: boolean;
  failure: Error | null;
  onDelete: () => Promise<unknown>;
  onClose: () => void;
}

export function DeleteDialog({
  title,
  name,
  consequence,
  pending,
  failure,
  onDelete,
  onClose,
}: DeleteDialogProps) {
  const { notices } = useServices();

  async function confirm(): Promise<void> {
    await onDelete();
    notices.success(`Deleted ${name}.`);
    onClose();
  }

  return (
    <ConfirmDialog
      title={title}
      action={title}
      pending={pending}
      error={failure ? describeError(failure) : undefined}
      onClose={onClose}
      onConfirm={() => void settled(confirm())}
    >
      {consequence}
    </ConfirmDialog>
  );
}
