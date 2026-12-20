<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useQuery } from "@tanstack/vue-query";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import QueryView from "@/components/QueryView.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import FormFrame from "@/components/ui/FormFrame.vue";
import SelectField from "@/components/ui/SelectField.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind, settled, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { LIMITS, newUser, type NewUser } from "@/core/api/schemas";

const emit = defineEmits<{ close: [] }>();
const { api, notices } = useServices();
const roles = useQuery(listAll(api, endpoints.roles.list));
const { mutateAsync: create, error } = useAction(endpoints.users.create);

async function save(body: NewUser): Promise<void> {
  await create({ body });
  notices.success(`Added ${body.email}.`);
  emit("close");
}

const form = useForm({
  defaultValues: { email: "", password: "", roleId: "" },
  validationLogic: validation,
  validators: { onDynamic: newUser },
  onSubmit: ({ value }) => settled(save(value)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <BaseDialog title="Add user" @close="$emit('close')">
    <QueryView v-slot="{ data }" :query="roles" loading="Loading roles">
      <FormFrame
        label="Add user"
        :submit="form.handleSubmit"
        :busy="busy"
        :failure="error"
        cancellable
        @cancel="$emit('close')"
      >
        <form.Field v-slot="slot" name="email">
          <TextField label="Email" type="email" v-bind="bind(slot)" />
        </form.Field>
        <form.Field v-slot="slot" name="password">
          <TextField
            label="Password"
            type="password"
            autocomplete="new-password"
            :hint="`At least ${LIMITS.passwordCharacters} characters`"
            v-bind="bind(slot)"
          />
        </form.Field>
        <form.Field v-slot="slot" name="roleId">
          <SelectField
            label="Role"
            placeholder="Choose a role"
            :options="data"
            v-bind="bind(slot)"
          />
        </form.Field>
      </FormFrame>
    </QueryView>
  </BaseDialog>
</template>
