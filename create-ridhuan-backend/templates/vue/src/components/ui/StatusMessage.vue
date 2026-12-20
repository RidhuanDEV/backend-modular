<script setup lang="ts">
defineProps<{ tone: "success" | "danger" }>();
</script>

<template>
  <div
    :role="tone === 'danger' ? 'alert' : 'status'"
    class="notice notice-plain"
    :class="{ 'notice-danger': tone === 'danger' }"
  >
    <p><slot /></p>
  </div>
</template>
