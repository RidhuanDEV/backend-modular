import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import { QueryView } from "@/components/query-view";
import { Dialog } from "@/components/ui/dialog";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { roleGrants, type Role } from "@/core/api/schemas";

interface GrantsDialogProps {
  role: Role;
  onClose: () => void;
}

export function GrantsDialog({ role, onClose }: GrantsDialogProps) {
  const { api, notices } = useServices();
  const permissions = useQuery(listAll(api, endpoints.permissions.list));
  const grant = useAction(endpoints.roles.grant);

  async function save(permissionIds: string[]): Promise<void> {
    await grant.mutateAsync({
      params: { id: role.id },
      body: { permissionIds },
    });
    notices.success(`Saved the permissions of ${role.name}.`);
    onClose();
  }

  const form = useAppForm({
    defaultValues: {
      permissionIds: role.permissions.map((permission) => permission.id),
    },
    validationLogic: validation,
    validators: { onDynamic: roleGrants },
    onSubmit: ({ value }) => settled(save(value.permissionIds)),
  });

  return (
    <Dialog title={`Permissions of ${role.name}`} onClose={onClose}>
      <QueryView query={permissions} loading="Loading permissions">
        {(options) => (
          <form.AppForm>
            <form.Frame submit="Save" failure={grant.error} onCancel={onClose}>
              <form.AppField name="permissionIds">
                {(field) => (
                  <field.Choices label="This role can" options={options} />
                )}
              </form.AppField>
            </form.Frame>
          </form.AppForm>
        )}
      </QueryView>
    </Dialog>
  );
}
