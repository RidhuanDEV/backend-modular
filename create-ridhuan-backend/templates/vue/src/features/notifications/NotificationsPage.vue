<script setup lang="ts">
import { computed, ref } from "vue";
import { useProfile } from "@/app/queries";
import QueryView from "@/components/QueryView.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import { PERMISSIONS } from "@/core/api/endpoints";
import { can } from "@/core/navigation";
import { useInbox } from "./inbox";
import InboxItem from "./InboxItem.vue";
import NewNotification from "./NewNotification.vue";

const profile = useProfile();
const isWriting = ref(false);
const inbox = useInbox();
// The recipient is looked up in the user list, which has its own permission.
const canSend = computed(
  () =>
    can(profile.value, PERMISSIONS.notifications) &&
    can(profile.value, PERMISSIONS.users),
);
</script>

<template>
  <div class="stack">
    <header class="page-header">
      <h1>Notifications</h1>
      <BaseButton v-if="canSend" @click="isWriting = true">
        Write notification
      </BaseButton>
    </header>
    <QueryView v-slot="{ data }" :query="inbox" loading="Loading notifications">
      <section class="panel" aria-label="Inbox">
        <p v-if="data.data.length === 0" class="quiet">Nothing here yet.</p>
        <InboxItem v-for="item in data.data" :key="item.id" :item="item" />
      </section>
    </QueryView>
    <NewNotification v-if="isWriting" @close="isWriting = false" />
  </div>
</template>
