<script setup lang="ts">
import FieldFrame from "./FieldFrame.vue";

defineOptions({ inheritAttrs: false });
const { type = "text", autocomplete = "off" } = defineProps<{
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  type?: "text" | "email" | "password" | "search";
  autocomplete?: string;
}>();
const value = defineModel<string>({ required: true });
</script>

<template>
  <FieldFrame v-slot="{ control }" :label="label" :error="error" :hint="hint">
    <input
      v-bind="{ ...$attrs, ...control }"
      v-model="value"
      :type="type"
      :autocomplete="autocomplete"
    />
  </FieldFrame>
</template>
