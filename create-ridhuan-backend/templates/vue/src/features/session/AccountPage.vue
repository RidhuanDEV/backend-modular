<script setup lang="ts">
import { computed } from "vue";
import { useProfile } from "@/app/queries";

const profile = useProfile();
const grants = computed(() => {
  const names = [...profile.value.permissions].sort();
  return names.length > 0 ? names.join(", ") : "None";
});
</script>

<template>
  <div class="stack">
    <h1>Your account</h1>
    <dl class="facts panel">
      <div>
        <dt>Email</dt>
        <dd>{{ profile.email }}</dd>
      </div>
      <div>
        <dt>Permissions</dt>
        <dd>{{ grants }}</dd>
      </div>
    </dl>
  </div>
</template>
