<script setup lang="ts">
import { RouterLink, useRouter } from "vue-router";
import { useServices } from "@/app/services";
import { endpoints } from "@/core/api/endpoints";
import { LIMITS, registration, type Credentials } from "@/core/api/schemas";
import CredentialsForm from "./CredentialsForm.vue";

const { api } = useServices();
const router = useRouter();

async function register(body: Credentials): Promise<void> {
  await api.call(endpoints.session.register, { body });
  await api.login(body);
  await router.push("/");
}
</script>

<template>
  <main class="centered">
    <div class="panel panel-narrow stack">
      <h1>Create an account</h1>
      <CredentialsForm
        label="Create account"
        :schema="registration"
        autocomplete="new-password"
        :hint="`At least ${LIMITS.passwordCharacters} characters`"
        :send="register"
      />
      <p>Already registered? <RouterLink to="/login">Sign in</RouterLink></p>
    </div>
  </main>
</template>
