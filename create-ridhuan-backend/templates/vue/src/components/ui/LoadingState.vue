<script setup lang="ts">
defineProps<{ label: string }>();
</script>

<template>
  <div class="state" role="status">
    <p class="quiet">{{ label }}</p>
  </div>
</template>
