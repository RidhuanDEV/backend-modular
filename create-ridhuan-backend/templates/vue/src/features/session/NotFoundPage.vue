<script setup lang="ts">
import { RouterLink } from "vue-router";
</script>

<template>
  <main class="centered">
    <div class="stack">
      <h1>Page not found</h1>
      <p>Check the address, or go back to your account.</p>
      <RouterLink to="/">Go to your account</RouterLink>
    </div>
  </main>
</template>
