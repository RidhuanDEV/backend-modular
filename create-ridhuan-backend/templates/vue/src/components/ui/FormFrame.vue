<script setup lang="ts">
import { nextTick, useTemplateRef } from "vue";
import { describeError } from "@/core/api/errors";
import BaseButton from "./BaseButton.vue";
import StatusMessage from "./StatusMessage.vue";

/** The form element, its failure message and its buttons. */
const { submit } = defineProps<{
  label: string;
  submit: () => Promise<void>;
  busy: boolean;
  failure?: Error | null;
  cancellable?: boolean;
}>();
defineEmits<{ cancel: [] }>();

const form = useTemplateRef<HTMLFormElement>("form");

async function send(): Promise<void> {
  await submit();
  await nextTick();
  form.value?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
}
</script>

<template>
  <form ref="form" class="stack" novalidate @submit.prevent="send">
    <slot />
    <StatusMessage v-if="failure" tone="danger">
      {{ describeError(failure) }}
    </StatusMessage>
    <div class="actions">
      <BaseButton v-if="cancellable" variant="quiet" @click="$emit('cancel')">
        Cancel
      </BaseButton>
      <BaseButton type="submit" :disabled="busy">{{ label }}</BaseButton>
    </div>
  </form>
</template>
