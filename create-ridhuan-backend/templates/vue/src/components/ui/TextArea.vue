<script setup lang="ts">
import FieldFrame from "./FieldFrame.vue";

defineOptions({ inheritAttrs: false });
defineProps<{ label: string; error?: string | undefined }>();
const value = defineModel<string>({ required: true });
</script>

<template>
  <FieldFrame v-slot="{ control }" :label="label" :error="error">
    <textarea v-bind="{ ...$attrs, ...control }" v-model="value" />
  </FieldFrame>
</template>
