<script setup lang="ts">
import BaseButton from "./BaseButton.vue";

defineProps<{ message: string }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="state" role="alert">
    <p>{{ message }}</p>
    <BaseButton variant="quiet" @click="$emit('retry')">Try again</BaseButton>
  </div>
</template>
