<script setup lang="ts">
import { RouterLink, useRoute, useRouter } from "vue-router";
import { useServices } from "@/app/services";
import { credentials, type Credentials } from "@/core/api/schemas";
import { safeRedirect } from "@/core/navigation";
import CredentialsForm from "./CredentialsForm.vue";

const { api } = useServices();
const route = useRoute();
const router = useRouter();

async function login(value: Credentials): Promise<void> {
  await api.login(value);
  await router.push(safeRedirect(route.query["redirect"]));
}
</script>

<template>
  <main class="centered">
    <div class="panel panel-narrow stack">
      <h1>Sign in</h1>
      <CredentialsForm
        label="Sign in"
        :schema="credentials"
        autocomplete="current-password"
        :send="login"
      />
      <p>
        No account yet?
        <RouterLink to="/register">Create an account</RouterLink>
      </p>
    </div>
  </main>
</template>
