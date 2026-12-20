<script setup lang="ts">
import type { PageMeta } from "@/core/api/schemas";
import BaseButton from "./BaseButton.vue";

defineProps<{ page: PageMeta }>();
defineEmits<{ change: [page: number] }>();
</script>

<template>
  <nav class="row" aria-label="Pages">
    <BaseButton
      variant="quiet"
      :disabled="!page.hasPrevPage"
      @click="$emit('change', page.page - 1)"
    >
      Previous
    </BaseButton>
    <p>Page {{ page.page }} of {{ Math.max(page.totalPages, 1) }}</p>
    <BaseButton
      variant="quiet"
      :disabled="!page.hasNextPage"
      @click="$emit('change', page.page + 1)"
    >
      Next
    </BaseButton>
  </nav>
</template>
