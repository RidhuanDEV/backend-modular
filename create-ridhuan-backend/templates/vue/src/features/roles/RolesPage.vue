<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { computed, shallowRef } from "vue";
import { useAction, useProfile } from "@/app/queries";
import { useServices } from "@/app/services";
import DeleteDialog from "@/components/DeleteDialog.vue";
import NameDialog from "@/components/NameDialog.vue";
import QueryView from "@/components/QueryView.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import DataTable from "@/components/ui/DataTable.vue";
import { columnsFor } from "@/components/ui/table";
import { endpoints, PERMISSIONS } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { roleName, type NameInput, type Role } from "@/core/api/schemas";
import { can } from "@/core/navigation";
import GrantsDialog from "./GrantsDialog.vue";

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "rename" | "grants" | "delete"; readonly role: Role };

const column = columnsFor<Role>();
const columns = column.columns([
  column.accessor("name", { header: "Name", enableSorting: false }),
  column.accessor((role) => grantNames(role), {
    id: "permissions",
    header: "Permissions",
    enableSorting: false,
  }),
]);

const { api } = useServices();
const profile = useProfile();
const open = shallowRef<Open>({ kind: "none" });
const roles = useQuery(listAll(api, endpoints.roles.list));
const create = useAction(endpoints.roles.create);
const rename = useAction(endpoints.roles.rename);
const remove = useAction(endpoints.roles.remove);
// The permission list has its own permission.
const canGrant = computed(() => can(profile.value, PERMISSIONS.permissions));

function grantNames(role: Role): string {
  const names = role.permissions.map((permission) => permission.name).sort();
  return names.length > 0 ? names.join(", ") : "None";
}

function saveName(id: string, body: NameInput): Promise<unknown> {
  return rename.mutateAsync({ params: { id }, body });
}

function close(): void {
  for (const action of [create, rename, remove]) {
    action.reset();
  }
  open.value = { kind: "none" };
}
</script>

<template>
  <div class="stack">
    <header class="page-header">
      <h1>Roles</h1>
      <BaseButton @click="open = { kind: 'new' }">Add role</BaseButton>
    </header>
    <QueryView v-slot="{ data }" :query="roles" loading="Loading roles">
      <DataTable
        caption="Roles"
        :columns="columns"
        :rows="data"
        :row-id="(role) => role.id"
        empty="No roles yet."
      >
        <template #actions="{ row: role }">
          <BaseButton
            v-if="canGrant"
            variant="quiet"
            :aria-label="`Permissions of ${role.name}`"
            @click="open = { kind: 'grants', role }"
          >
            Permissions
          </BaseButton>
          <BaseButton
            variant="quiet"
            :aria-label="`Rename ${role.name}`"
            @click="open = { kind: 'rename', role }"
          >
            Rename
          </BaseButton>
          <BaseButton
            variant="quiet"
            :aria-label="`Delete ${role.name}`"
            @click="open = { kind: 'delete', role }"
          >
            Delete
          </BaseButton>
        </template>
      </DataTable>
    </QueryView>
    <NameDialog
      v-if="open.kind === 'new'"
      title="Add role"
      submit="Add role"
      :schema="roleName"
      :failure="create.error.value"
      :save="(body) => create.mutateAsync({ body })"
      @close="close"
    />
    <NameDialog
      v-else-if="open.kind === 'rename'"
      :title="`Rename ${open.role.name}`"
      submit="Save"
      :schema="roleName"
      :initial="open.role.name"
      :failure="rename.error.value"
      :save="saveName.bind(null, open.role.id)"
      @close="close"
    />
    <GrantsDialog
      v-else-if="open.kind === 'grants'"
      :role="open.role"
      @close="close"
    />
    <DeleteDialog
      v-else-if="open.kind === 'delete'"
      title="Delete role"
      :name="open.role.name"
      :busy="remove.isPending.value"
      :failure="remove.error.value"
      :remove="remove.mutateAsync.bind(null, { params: { id: open.role.id } })"
      @close="close"
    >
      Delete {{ open.role.name }}? A role that still has users cannot be
      deleted.
    </DeleteDialog>
  </div>
</template>
