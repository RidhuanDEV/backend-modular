<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useQuery } from "@tanstack/vue-query";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import QueryView from "@/components/QueryView.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import ChoiceList from "@/components/ui/ChoiceList.vue";
import FormFrame from "@/components/ui/FormFrame.vue";
import { bind, settled, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { roleGrants, type Role } from "@/core/api/schemas";

const { role } = defineProps<{ role: Role }>();
const emit = defineEmits<{ close: [] }>();
const { api, notices } = useServices();
const permissions = useQuery(listAll(api, endpoints.permissions.list));
const { mutateAsync: grant, error } = useAction(endpoints.roles.grant);

async function save(permissionIds: string[]): Promise<void> {
  await grant({ params: { id: role.id }, body: { permissionIds } });
  notices.success(`Saved the permissions of ${role.name}.`);
  emit("close");
}

const form = useForm({
  defaultValues: {
    permissionIds: role.permissions.map((permission) => permission.id),
  },
  validationLogic: validation,
  validators: { onDynamic: roleGrants },
  onSubmit: ({ value }) => settled(save(value.permissionIds)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <BaseDialog :title="`Permissions of ${role.name}`" @close="$emit('close')">
    <QueryView
      v-slot="{ data }"
      :query="permissions"
      loading="Loading permissions"
    >
      <FormFrame
        label="Save"
        :submit="form.handleSubmit"
        :busy="busy"
        :failure="error"
        cancellable
        @cancel="$emit('close')"
      >
        <form.Field v-slot="slot" name="permissionIds">
          <ChoiceList
            label="This role can"
            :options="data"
            v-bind="bind(slot)"
          />
        </form.Field>
      </FormFrame>
    </QueryView>
  </BaseDialog>
</template>
