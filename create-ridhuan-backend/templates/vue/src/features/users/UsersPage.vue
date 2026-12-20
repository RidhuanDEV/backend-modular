<script setup lang="ts">
import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { computed, shallowRef } from "vue";
import { useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import { useAction, useProfile } from "@/app/queries";
import { useServices } from "@/app/services";
import DeleteDialog from "@/components/DeleteDialog.vue";
import QueryView from "@/components/QueryView.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import DataTable from "@/components/ui/DataTable.vue";
import { columnsFor, type Sort } from "@/components/ui/table";
import { endpoints, PERMISSIONS } from "@/core/api/endpoints";
import { queryFor } from "@/core/api/queries";
import type { User } from "@/core/api/schemas";
import { can } from "@/core/navigation";
import EditUser from "./EditUser.vue";
import NewUser from "./NewUser.vue";
import SearchForm from "./SearchForm.vue";
import { userListState } from "./user-list-state";

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "edit" | "delete"; readonly user: User };

const PAGE_SIZE = 10;
const column = columnsFor<User>();
const columns = column.columns([
  column.accessor("email", { header: "Email" }),
  column.accessor((user) => user.role.name, {
    id: "role",
    header: "Role",
    enableSorting: false,
  }),
]);

const { api } = useServices();
const route = useRoute();
const router = useRouter();
const profile = useProfile();
const open = shallowRef<Open>({ kind: "none" });

const state = computed(() => userListState.parse(route.query));
const users = useQuery(() => ({
  ...queryFor(api, endpoints.users.list, {
    query: { ...state.value, limit: PAGE_SIZE },
  }),
  placeholderData: keepPreviousData,
}));
const { isPlaceholderData } = users;
const {
  mutateAsync: remove,
  isPending: isRemoving,
  error: removeError,
  reset,
} = useAction(endpoints.users.remove);

// Choosing a role needs the role list, which has its own permission.
const canChooseRole = computed(() => can(profile.value, PERMISSIONS.roles));
const sort = computed(
  () =>
    state.value.sortBy && {
      column: state.value.sortBy,
      direction: state.value.orderBy ?? "asc",
    },
);
const empty = computed(() =>
  state.value.search
    ? `No user matches "${state.value.search}".`
    : "No users yet.",
);

function go(changes: LocationQueryRaw): void {
  void router.push({ query: { ...route.query, ...changes } });
}

function changeSort(next: Sort | undefined): void {
  go({ page: undefined, sortBy: next && "email", orderBy: next?.direction });
}

function close(): void {
  reset();
  open.value = { kind: "none" };
}
</script>

<template>
  <div class="stack">
    <header class="page-header">
      <h1>Users</h1>
      <BaseButton v-if="canChooseRole" @click="open = { kind: 'new' }">
        Add user
      </BaseButton>
    </header>
    <SearchForm
      :key="state.search ?? ''"
      :initial="state.search ?? ''"
      @search="(search) => go({ page: undefined, search: search || undefined })"
    />
    <QueryView v-slot="{ data }" :query="users" loading="Loading users">
      <DataTable
        caption="Users"
        :columns="columns"
        :rows="data.data"
        :row-id="(user) => user.id"
        :empty="empty"
        :busy="isPlaceholderData"
        :sort="sort"
        :page="data.meta"
        @sort-change="changeSort"
        @page-change="(page) => go({ page })"
      >
        <template #actions="{ row: user }">
          <BaseButton
            variant="quiet"
            :aria-label="`Edit ${user.email}`"
            @click="open = { kind: 'edit', user }"
          >
            Edit
          </BaseButton>
          <BaseButton
            variant="quiet"
            :aria-label="`Delete ${user.email}`"
            :disabled="user.id === profile.id"
            @click="open = { kind: 'delete', user }"
          >
            Delete
          </BaseButton>
        </template>
      </DataTable>
    </QueryView>
    <NewUser v-if="open.kind === 'new'" @close="close" />
    <EditUser
      v-else-if="open.kind === 'edit'"
      :user="open.user"
      :can-choose-role="canChooseRole"
      @close="close"
    />
    <DeleteDialog
      v-else-if="open.kind === 'delete'"
      title="Delete user"
      :name="open.user.email"
      :busy="isRemoving"
      :failure="removeError"
      :remove="remove.bind(null, { params: { id: open.user.id } })"
      @close="close"
    >
      {{ open.user.email }} can no longer sign in. You cannot undo this here.
    </DeleteDialog>
  </div>
</template>
