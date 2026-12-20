<script setup lang="ts">
import { onScopeDispose, shallowRef } from "vue";
import type { Notices } from "@/core/notices";

const { notices } = defineProps<{ notices: Notices }>();
const items = shallowRef(notices.list());
const stop = notices.subscribe(() => {
  items.value = notices.list();
});
onScopeDispose(stop);
</script>

<template>
  <div class="toasts" role="status">
    <div
      v-for="{ id, tone, text } in items"
      :key="id"
      class="notice"
      :class="{ 'notice-danger': tone === 'danger' }"
    >
      <p>{{ text }}</p>
      <button
        type="button"
        class="close"
        aria-label="Close message"
        @click="notices.dismiss(id)"
      >
        ×
      </button>
    </div>
  </div>
</template>
