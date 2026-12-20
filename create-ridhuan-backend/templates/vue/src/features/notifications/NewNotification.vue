<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import { useMutation } from "@tanstack/vue-query";
import { useServices } from "@/app/services";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import FormFrame from "@/components/ui/FormFrame.vue";
import TextArea from "@/components/ui/TextArea.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind, settled, validation } from "@/components/ui/form";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import {
  draftNotification,
  sendNotification,
  type DraftNotification,
} from "@/core/recipients";

const emit = defineEmits<{ close: [] }>();
const { api, notices, queryClient } = useServices();
const { mutateAsync: send, error } = useMutation({
  mutationFn: (draft: DraftNotification) => sendNotification(api, draft),
  onSuccess: () => refreshAfter(queryClient, endpoints.notifications.send),
});

async function save(draft: DraftNotification): Promise<void> {
  await send(draft);
  notices.success(`Sent to ${draft.email.trim()}.`);
  emit("close");
}

const form = useForm({
  defaultValues: { email: "", title: "", body: "" },
  validationLogic: validation,
  validators: { onDynamic: draftNotification },
  onSubmit: ({ value }) => settled(save(value)),
});
const busy = form.useSelector((state) => state.isSubmitting);
</script>

<template>
  <BaseDialog title="Write notification" @close="$emit('close')">
    <FormFrame
      label="Send"
      :submit="form.handleSubmit"
      :busy="busy"
      :failure="error"
      cancellable
      @cancel="$emit('close')"
    >
      <form.Field v-slot="slot" name="email">
        <TextField label="Recipient email" type="email" v-bind="bind(slot)" />
      </form.Field>
      <form.Field v-slot="slot" name="title">
        <TextField label="Title" v-bind="bind(slot)" />
      </form.Field>
      <form.Field v-slot="slot" name="body">
        <TextArea label="Message" v-bind="bind(slot)" />
      </form.Field>
    </FormFrame>
  </BaseDialog>
</template>
