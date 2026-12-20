import { useMutation } from "@tanstack/react-query";
import { useServices } from "@/app/services";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { LIMITS, registration, type Registration } from "@/core/api/schemas";

interface RegisterFormProps {
  onDone: () => Promise<void>;
}

export function RegisterForm({ onDone }: RegisterFormProps) {
  const { api } = useServices();
  const register = useMutation({
    mutationFn: async (body: Registration) => {
      await api.call(endpoints.session.register, { body });
      await api.login(body);
    },
    onSuccess: onDone,
  });
  const form = useAppForm({
    defaultValues: { email: "", password: "" },
    validationLogic: validation,
    validators: { onDynamic: registration },
    onSubmit: ({ value }) => settled(register.mutateAsync(value)),
  });

  return (
    <form.AppForm>
      <form.Frame submit="Create account" failure={register.error}>
        <form.AppField name="email">
          {(field) => (
            <field.Text label="Email" type="email" autoComplete="username" />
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
      </form.Frame>
    </form.AppForm>
  );
}
