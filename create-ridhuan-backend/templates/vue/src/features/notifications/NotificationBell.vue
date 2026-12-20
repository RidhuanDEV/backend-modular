<script setup lang="ts">
import { computed, onScopeDispose, useId, useTemplateRef, watch } from "vue";
import { RouterLink } from "vue-router";
import { useServices } from "@/app/services";
import BaseButton from "@/components/ui/BaseButton.vue";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import { summarizeUnread } from "@/core/inbox";
import { followNotifications } from "@/core/live";
import { useInbox } from "./inbox";
import InboxItem from "./InboxItem.vue";

/** Shows unread notifications and announces new ones. Mount it once. */
const { api, notices, queryClient } = useServices();
const panel = useTemplateRef("panel");
const panelId = useId();
const { data } = useInbox();
const summary = computed(() => summarizeUnread(data.value?.data ?? []));

const stop = new AbortController();
onScopeDispose(() => {
  stop.abort();
});

watch(
  data,
  (reply) => {
    void followNotifications(api, {
      after: reply?.data[0]?.id,
      signal: stop.signal,
      onArrival: ({ title }) => {
        notices.success(`New notification: ${title}`);
        void refreshAfter(queryClient, endpoints.notifications.send);
      },
    });
  },
  { once: true },
);
</script>

<template>
  <BaseButton
    variant="icon"
    :aria-label="summary.label"
    :popovertarget="panelId"
  >
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </svg>
    <span v-if="summary.badge" class="badge">{{ summary.badge }}</span>
  </BaseButton>
  <section
    :id="panelId"
    ref="panel"
    popover="auto"
    aria-label="Unread notifications"
    class="bell-panel"
  >
    <div class="stack">
      <p v-if="summary.latest.length === 0" class="quiet">Nothing new.</p>
      <div>
        <InboxItem v-for="item in summary.latest" :key="item.id" :item="item" />
      </div>
      <RouterLink to="/notifications" @click="panel?.hidePopover()">
        See all notifications
      </RouterLink>
    </div>
  </section>
</template>
