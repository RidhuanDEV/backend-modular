<script setup lang="ts">
import { RouterLink } from "vue-router";
</script>

<template>
  <div class="stack">
    <h1>You cannot open this page</h1>
    <p>Your role does not include it. Ask an administrator for access.</p>
    <RouterLink to="/">Go to your account</RouterLink>
  </div>
</template>
