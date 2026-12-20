import { useQuery } from "@tanstack/react-query";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import { QueryView } from "@/components/query-view";
import { Dialog } from "@/components/ui/dialog";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import {
  LIMITS,
  newUser,
  userChanges,
  type NewUser as NewUserInput,
  type User,
  type UserChanges,
} from "@/core/api/schemas";

export function NewUser({ onClose }: { onClose: () => void }) {
  const { api, notices } = useServices();
  const roles = useQuery(listAll(api, endpoints.roles.list));
  const create = useAction(endpoints.users.create);

  async function save(body: NewUserInput): Promise<void> {
    await create.mutateAsync({ body });
    notices.success(`Added ${body.email}.`);
    onClose();
  }

  const form = useAppForm({
    defaultValues: { email: "", password: "", roleId: "" },
    validationLogic: validation,
    validators: { onDynamic: newUser },
    onSubmit: ({ value }) => settled(save(value)),
  });

  return (
    <Dialog title="Add user" onClose={onClose}>
      <QueryView query={roles} loading="Loading roles">
        {(options) => (
          <form.AppForm>
            <form.Frame
              submit="Add user"
              failure={create.error}
              onCancel={onClose}
            >
              <form.AppField name="email">
                {(field) => (
                  <field.Text label="Email" type="email" autoComplete="off" />
                )}
              </form.AppField>
              <form.AppField name="password">
                {(field) => (
                  <field.Text
                    label="Password"
                    type="password"
                    autoComplete="new-password"
                    hint={`At least ${LIMITS.passwordCharacters} characters`}
                  />
                )}
              </form.AppField>
              <form.AppField name="roleId">
                {(field) => (
                  <field.Select
                    label="Role"
                    placeholder="Choose a role"
                    options={options}
                  />
                )}
              </form.AppField>
            </form.Frame>
          </form.AppForm>
        )}
      </QueryView>
    </Dialog>
  );
}

interface EditUserProps {
  user: User;
  canChooseRole: boolean;
  onClose: () => void;
}

export function EditUser({ user, canChooseRole, onClose }: EditUserProps) {
  const { api, notices } = useServices();
  const roles = useQuery({
    ...listAll(api, endpoints.roles.list),
    enabled: canChooseRole,
  });
  const update = useAction(endpoints.users.update);

  async function save(body: UserChanges): Promise<void> {
    await update.mutateAsync({ params: { id: user.id }, body });
    notices.success(`Saved ${body.email}.`);
    onClose();
  }

  const form = useAppForm({
    defaultValues: { email: user.email, roleId: user.roleId },
    validationLogic: validation,
    validators: { onDynamic: userChanges },
    onSubmit: ({ value }) => settled(save(value)),
  });

  return (
    <Dialog title={`Edit ${user.email}`} onClose={onClose}>
      <form.AppForm>
        <form.Frame submit="Save" failure={update.error} onCancel={onClose}>
          <form.AppField name="email">
            {(field) => (
              <field.Text label="Email" type="email" autoComplete="off" />
            )}
          </form.AppField>
          <form.AppField name="roleId">
            {(field) => (
              <field.Select
                label="Role"
                placeholder="Choose a role"
                options={roles.data ?? [user.role]}
              />
            )}
          </form.AppField>
        </form.Frame>
      </form.AppForm>
    </Dialog>
  );
}
