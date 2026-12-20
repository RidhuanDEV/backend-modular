<script setup lang="ts" generic="Data">
import type { UseQueryReturnType } from "@tanstack/vue-query";
import FailureState from "@/components/ui/FailureState.vue";
import LoadingState from "@/components/ui/LoadingState.vue";
import { describeError } from "@/core/api/errors";

/** Shows the loading and error states, so no screen can forget them. */
const { query } = defineProps<{
  query: UseQueryReturnType<Data, Error>;
  loading: string;
}>();
defineSlots<{ default: (scope: { data: Data }) => unknown }>();
const { data, error, refetch } = query;
</script>

<template>
  <slot v-if="data !== undefined" :data="data" />
  <FailureState
    v-else-if="error"
    :message="describeError(error)"
    @retry="refetch()"
  />
  <LoadingState v-else :label="loading" />
</template>
