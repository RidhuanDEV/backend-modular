<script setup lang="ts">
const styles = {
  primary: "button",
  quiet: "button button-quiet",
  danger: "button button-danger",
  icon: "button button-icon",
} as const;

const { variant = "primary", type = "button" } = defineProps<{
  variant?: keyof typeof styles;
  type?: "button" | "submit";
}>();
</script>

<template>
  <button :type="type" :class="styles[variant]"><slot /></button>
</template>
