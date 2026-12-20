<script setup lang="ts">
import { useServices } from "@/app/services";
import BaseButton from "@/components/ui/BaseButton.vue";
import BaseDialog from "@/components/ui/BaseDialog.vue";
import StatusMessage from "@/components/ui/StatusMessage.vue";
import { settled } from "@/components/ui/form";
import { describeError } from "@/core/api/errors";

const { name, remove } = defineProps<{
  title: string;
  name: string;
  busy: boolean;
  failure: Error | null;
  remove: () => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();
const { notices } = useServices();

async function removeAndClose(): Promise<void> {
  await remove();
  notices.success(`Deleted ${name}.`);
  emit("close");
}
</script>

<template>
  <BaseDialog :title="title" @close="$emit('close')">
    <p><slot /></p>
    <StatusMessage v-if="failure" tone="danger">
      {{ describeError(failure) }}
    </StatusMessage>
    <div class="actions">
      <BaseButton variant="quiet" @click="$emit('close')">Cancel</BaseButton>
      <BaseButton
        variant="danger"
        :disabled="busy"
        @click="settled(removeAndClose())"
      >
        {{ title }}
      </BaseButton>
    </div>
  </BaseDialog>
</template>
