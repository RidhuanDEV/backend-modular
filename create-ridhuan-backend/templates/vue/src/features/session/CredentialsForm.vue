<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useMutation } from "@tanstack/vue-query";
import FormFrame from "@/components/ui/FormFrame.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind, settled, validation } from "@/components/ui/form";
import type {
  credentials,
  registration,
  Credentials,
} from "@/core/api/schemas";

/** Signing in and registering ask for the same fields under different rules. */
const { schema, send } = defineProps<{
  label: string;
  schema: typeof credentials | typeof registration;
  autocomplete: "current-password" | "new-password";
  hint?: string;
  send: (value: Credentials) => Promise<void>;
}>();

const { mutateAsync, error } = useMutation({
  mutationFn: (value: Credentials) => send(value),
});
const form = useForm({
  defaultValues: { email: "", password: "" },
  validationLogic: validation,
  validators: { onDynamic: schema },
  onSubmit: ({ value }) => settled(mutateAsync(value)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <FormFrame
    :label="label"
    :submit="form.handleSubmit"
    :busy="busy"
    :failure="error"
  >
    <form.Field v-slot="slot" name="email">
      <TextField
        label="Email"
        type="email"
        autocomplete="username"
        v-bind="bind(slot)"
      />
    </form.Field>
    <form.Field v-slot="slot" name="password">
      <TextField
        label="Password"
        type="password"
        :autocomplete="autocomplete"
        :hint="hint"
        v-bind="bind(slot)"
      />
    </form.Field>
  </FormFrame>
</template>
