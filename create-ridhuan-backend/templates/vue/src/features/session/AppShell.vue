<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import { computed } from "vue";
import { RouterLink, RouterView } from "vue-router";
import { useProfile } from "@/app/queries";
import { useServices } from "@/app/services";
import BaseButton from "@/components/ui/BaseButton.vue";
import { describeError } from "@/core/api/errors";
import { can, navigation } from "@/core/navigation";
// @feature:notifications:start
import NotificationBell from "@/features/notifications/NotificationBell.vue";
// @feature:notifications:end

const { api, notices } = useServices();
const profile = useProfile();
const { mutate: signOut, isPending } = useMutation({
  mutationFn: () => api.logout(),
  onError: (error) => {
    notices.danger(describeError(error));
  },
});
const items = computed(() =>
  navigation.filter((item) => can(profile.value, item.access)),
);
</script>

<template>
  <div class="shell">
    <a class="skip" href="#content">Skip to content</a>
    <header class="sidebar">
      <div class="brand-row">
        <p class="brand">Admin</p>
        <!-- @feature:notifications:start -->
        <NotificationBell />
        <!-- @feature:notifications:end -->
      </div>
      <nav aria-label="Main">
        <RouterLink
          v-for="item in items"
          :key="item.path"
          :to="item.path"
          class="nav-link"
        >
          {{ item.label }}
        </RouterLink>
      </nav>
      <div class="account">
        <p>{{ profile.email }}</p>
        <BaseButton variant="quiet" :disabled="isPending" @click="signOut()">
          Sign out
        </BaseButton>
      </div>
    </header>
    <main id="content" class="content" tabindex="-1">
      <RouterView />
    </main>
  </div>
</template>
