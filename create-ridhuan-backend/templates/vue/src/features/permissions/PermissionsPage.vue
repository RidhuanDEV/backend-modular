<script setup lang="ts">
import { useQuery } from "@tanstack/vue-query";
import { shallowRef } from "vue";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import DeleteDialog from "@/components/DeleteDialog.vue";
import NameDialog from "@/components/NameDialog.vue";
import QueryView from "@/components/QueryView.vue";
import BaseButton from "@/components/ui/BaseButton.vue";
import DataTable from "@/components/ui/DataTable.vue";
import { columnsFor } from "@/components/ui/table";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import {
  permissionName,
  type NameInput,
  type Permission,
} from "@/core/api/schemas";

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "rename" | "delete"; readonly permission: Permission };

const column = columnsFor<Permission>();
const columns = column.columns([
  column.accessor("name", { header: "Name", enableSorting: false }),
]);

const { api } = useServices();
const open = shallowRef<Open>({ kind: "none" });
const permissions = useQuery(listAll(api, endpoints.permissions.list));
const create = useAction(endpoints.permissions.create);
const rename = useAction(endpoints.permissions.rename);
const remove = useAction(endpoints.permissions.remove);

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
      <h1>Permissions</h1>
      <BaseButton @click="open = { kind: 'new' }">Add permission</BaseButton>
    </header>
    <QueryView
      v-slot="{ data }"
      :query="permissions"
      loading="Loading permissions"
    >
      <DataTable
        caption="Permissions"
        :columns="columns"
        :rows="data"
        :row-id="(permission) => permission.id"
        empty="No permissions yet."
      >
        <template #actions="{ row: permission }">
          <BaseButton
            variant="quiet"
            :aria-label="`Rename ${permission.name}`"
            @click="open = { kind: 'rename', permission }"
          >
            Rename
          </BaseButton>
          <BaseButton
            variant="quiet"
            :aria-label="`Delete ${permission.name}`"
            @click="open = { kind: 'delete', permission }"
          >
            Delete
          </BaseButton>
        </template>
      </DataTable>
    </QueryView>
    <NameDialog
      v-if="open.kind === 'new'"
      title="Add permission"
      submit="Add permission"
      :schema="permissionName"
      hint="Backend code checks this name, for example manage_invoices."
      :failure="create.error.value"
      :save="(body) => create.mutateAsync({ body })"
      @close="close"
    />
    <NameDialog
      v-else-if="open.kind === 'rename'"
      :title="`Rename ${open.permission.name}`"
      submit="Save"
      :schema="permissionName"
      :initial="open.permission.name"
      :failure="rename.error.value"
      :save="saveName.bind(null, open.permission.id)"
      @close="close"
    />
    <DeleteDialog
      v-else-if="open.kind === 'delete'"
      title="Delete permission"
      :name="open.permission.name"
      :busy="remove.isPending.value"
      :failure="remove.error.value"
      :remove="
        remove.mutateAsync.bind(null, { params: { id: open.permission.id } })
      "
      @close="close"
    >
      Delete {{ open.permission.name }}? Every role loses it.
    </DeleteDialog>
  </div>
</template>
