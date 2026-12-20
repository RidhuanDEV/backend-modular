<script setup lang="ts">
import { useId } from "vue";
import type { Option } from "./options";

defineProps<{
  label: string;
  options: readonly Option[];
  error?: string | undefined;
}>();
const selected = defineModel<string[]>({ required: true });
const errorId = useId();

function toggle(id: string): void {
  const others = selected.value.filter((item) => item !== id);
  const isSelected = others.length < selected.value.length;
  selected.value = isSelected ? others : [...others, id];
}
</script>

<template>
  <fieldset
    class="choices"
    :aria-describedby="error === undefined ? undefined : errorId"
  >
    <legend>{{ label }}</legend>
    <label v-for="option in options" :key="option.id" class="choice">
      <input
        type="checkbox"
        :checked="selected.includes(option.id)"
        @change="toggle(option.id)"
      />
      {{ option.name }}
    </label>
    <p v-if="error !== undefined" :id="errorId" class="field-error">
      {{ error }}
    </p>
  </fieldset>
</template>
