<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useServices } from "@/app/services";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import FormFrame from "@/components/ui/FormFrame.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind, settled, validation } from "@/components/ui/form";
import type { NameInput, permissionName, roleName } from "@/core/api/schemas";

/** Creates or renames anything that only has a name. */
const {
  schema,
  initial = "",
  save,
} = defineProps<{
  title: string;
  submit: string;
  schema: typeof roleName | typeof permissionName;
  initial?: string;
  hint?: string | undefined;
  failure: Error | null;
  save: (body: NameInput) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();
const { notices } = useServices();

async function saveAndClose(body: NameInput): Promise<void> {
  await save(body);
  notices.success(`Saved ${body.name.trim()}.`);
  emit("close");
}

const form = useForm({
  defaultValues: { name: initial },
  validationLogic: validation,
  validators: { onDynamic: schema },
  onSubmit: ({ value }) => settled(saveAndClose(value)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <BaseDialog :title="title" @close="$emit('close')">
    <FormFrame
      :label="submit"
      :submit="form.handleSubmit"
      :busy="busy"
      :failure="failure"
      cancellable
      @cancel="$emit('close')"
    >
      <form.Field v-slot="slot" name="name">
        <TextField label="Name" :hint="hint" v-bind="bind(slot)" />
      </form.Field>
    </FormFrame>
  </BaseDialog>
</template>
