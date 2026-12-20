<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useQuery } from "@tanstack/vue-query";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import FormFrame from "@/components/ui/FormFrame.vue";
import SelectField from "@/components/ui/SelectField.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind, settled, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { userChanges, type User, type UserChanges } from "@/core/api/schemas";

const { user, canChooseRole } = defineProps<{
  user: User;
  canChooseRole: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const { api, notices } = useServices();
const { data: roles } = useQuery(() => ({
  ...listAll(api, endpoints.roles.list),
  enabled: canChooseRole,
}));
const { mutateAsync: update, error } = useAction(endpoints.users.update);

async function save(body: UserChanges): Promise<void> {
  await update({ params: { id: user.id }, body });
  notices.success(`Saved ${body.email}.`);
  emit("close");
}

const form = useForm({
  defaultValues: { email: user.email, roleId: user.roleId },
  validationLogic: validation,
  validators: { onDynamic: userChanges },
  onSubmit: ({ value }) => settled(save(value)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <BaseDialog :title="`Edit ${user.email}`" @close="$emit('close')">
    <FormFrame
      label="Save"
      :submit="form.handleSubmit"
      :busy="busy"
      :failure="error"
      cancellable
      @cancel="$emit('close')"
    >
      <form.Field v-slot="slot" name="email">
        <TextField label="Email" type="email" v-bind="bind(slot)" />
      </form.Field>
      <form.Field v-slot="slot" name="roleId">
        <SelectField
          label="Role"
          placeholder="Choose a role"
          :options="roles ?? [user.role]"
          v-bind="bind(slot)"
        />
      </form.Field>
    </FormFrame>
  </BaseDialog>
</template>
