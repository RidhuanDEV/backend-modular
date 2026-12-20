<script setup lang="ts">
import { computed, useId } from "vue";

const { error, hint } = defineProps<{
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}>();

const id = useId();
const note = computed(() => error ?? hint);
const control = computed(() => ({
  id,
  class: "input",
  "aria-invalid": error !== undefined,
  "aria-describedby": note.value === undefined ? undefined : `${id}-note`,
}));
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <slot :control="control" />
    <p
      v-if="note !== undefined"
      :id="`${id}-note`"
      :class="error ? 'field-error' : 'field-hint'"
    >
      {{ note }}
    </p>
  </div>
</template>
