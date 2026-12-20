import { useMutation } from "@tanstack/react-query";
import { useServices } from "@/app/services";
import { settled, useAppForm, validation } from "@/components/ui/form";
import { credentials, type Credentials } from "@/core/api/schemas";

interface LoginFormProps {
  onDone: () => Promise<void>;
}

export function LoginForm({ onDone }: LoginFormProps) {
  const { api } = useServices();
  const login = useMutation({
    mutationFn: (value: Credentials) => api.login(value),
    onSuccess: onDone,
  });
  const form = useAppForm({
    defaultValues: { email: "", password: "" },
    validationLogic: validation,
    validators: { onDynamic: credentials },
    onSubmit: ({ value }) => settled(login.mutateAsync(value)),
  });

  return (
    <form.AppForm>
      <form.Frame submit="Sign in" failure={login.error}>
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
              autoComplete="current-password"
            />
          )}
        </form.AppField>
      </form.Frame>
    </form.AppForm>
  );
}
