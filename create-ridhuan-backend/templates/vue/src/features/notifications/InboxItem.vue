<script setup lang="ts">
import { computed } from "vue";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import BaseButton from "@/components/ui/BaseButton.vue";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import type { Notification } from "@/core/api/schemas";

const { item } = defineProps<{ item: Notification }>();
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const { notices } = useServices();
const { mutate: read, isPending } = useAction(endpoints.notifications.read);
const isUnread = computed(() => item.readAt === null);
const sentAt = computed(() => dateFormat.format(new Date(item.createdAt)));

function markAsRead(): void {
  read(
    { params: { id: item.id } },
    {
      onError: (error) => {
        notices.danger(describeError(error));
      },
    },
  );
}
</script>

<template>
  <article class="message" :class="{ 'message-unread': isUnread }">
    <h2>{{ item.title }}</h2>
    <p>{{ item.body }}</p>
    <div class="row">
      <time class="quiet" :datetime="item.createdAt">{{ sentAt }}</time>
      <BaseButton
        v-if="isUnread"
        variant="quiet"
        :aria-label="`Mark as read: ${item.title}`"
        :disabled="isPending"
        @click="markAsRead"
      >
        Mark as read
      </BaseButton>
    </div>
  </article>
</template>
