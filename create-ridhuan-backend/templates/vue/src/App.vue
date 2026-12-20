<script setup lang="ts">
import type { ShallowRef } from "vue";
import { RouterView, useRouter } from "vue-router";
import FailureState from "@/components/ui/FailureState.vue";
import ToastList from "@/components/ui/ToastList.vue";
import { describeError } from "@/core/api/errors";
import type { NavigationFailure } from "./app/router";
import { useServices } from "./app/services";

defineProps<{ failure: ShallowRef<NavigationFailure | null> }>();

const { notices } = useServices();
const router = useRouter();

function retry(path: string): void {
  void router.replace({ path, force: true });
}
</script>

<template>
  <FailureState
    v-if="failure.value"
    :message="describeError(failure.value.error)"
    @retry="retry(failure.value.path)"
  />
  <RouterView v-else />
  <ToastList :notices="notices" />
</template>
