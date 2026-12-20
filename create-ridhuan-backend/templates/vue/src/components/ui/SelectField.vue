<script setup lang="ts">
import FieldFrame from "./FieldFrame.vue";
import type { Option } from "./options";

defineOptions({ inheritAttrs: false });
defineProps<{
  label: string;
  placeholder: string;
  options: readonly Option[];
  error?: string | undefined;
}>();
const value = defineModel<string>({ required: true });
</script>

<template>
  <FieldFrame v-slot="{ control }" :label="label" :error="error">
    <select v-bind="{ ...$attrs, ...control }" v-model="value">
      <option value="">{{ placeholder }}</option>
      <option v-for="option in options" :key="option.id" :value="option.id">
        {{ option.name }}
      </option>
    </select>
  </FieldFrame>
</template>
