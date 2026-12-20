<script setup lang="ts" generic="Row extends object">
import { FlexRender, useTable, type ColumnDef } from "@tanstack/vue-table";
import { computed } from "vue";
import type { PageMeta } from "@/core/api/schemas";
import PageButtons from "./PageButtons.vue";
import { features, type Features, type Sort } from "./table";

/** The server sorts and paginates. The table only holds that state. */
const { rows, columns, rowId, sort, page } = defineProps<{
  /** Names the table for screen readers. */
  caption: string;
  columns: readonly ColumnDef<Features, Row>[];
  rows: readonly Row[];
  rowId: (row: Row) => string;
  empty: string;
  busy?: boolean;
  sort?: Sort | undefined;
  page?: PageMeta | undefined;
}>();
const emit = defineEmits<{
  sortChange: [sort: Sort | undefined];
  pageChange: [page: number];
}>();
defineSlots<{ actions?: (scope: { row: Row }) => unknown }>();

const sortNames = { asc: "ascending", desc: "descending" } as const;
const sortMarks = { asc: "↑", desc: "↓" } as const;

const sorting = computed(() =>
  sort ? [{ id: sort.column, desc: sort.direction === "desc" }] : [],
);
const pagination = computed(() => ({
  pageIndex: (page?.page ?? 1) - 1,
  pageSize: page?.limit ?? Math.max(rows.length, 1),
}));

const table = useTable<Features, Row>({
  features,
  columns: computed(() => columns),
  data: computed(() => rows),
  getRowId: (row: Row) => rowId(row),
  manualPagination: true,
  manualSorting: true,
  rowCount: computed(() => page?.totalItems ?? rows.length),
  state: computed(() => ({
    sorting: sorting.value,
    pagination: pagination.value,
  })),
  onSortingChange: (change) => {
    const next = typeof change === "function" ? change(sorting.value) : change;
    const [first] = next;
    emit(
      "sortChange",
      first && { column: first.id, direction: first.desc ? "desc" : "asc" },
    );
  },
});
</script>

<template>
  <div class="stack">
    <div class="table-frame" role="region" :aria-label="caption" tabindex="0">
      <table class="table" :aria-busy="busy">
        <caption class="visually-hidden">
          {{
            caption
          }}
        </caption>
        <thead>
          <tr v-for="group in table.getHeaderGroups()" :key="group.id">
            <template v-for="header in group.headers" :key="header.id">
              <th
                v-if="header.column.getCanSort()"
                scope="col"
                :aria-sort="
                  sort?.column === header.column.id
                    ? sortNames[sort.direction]
                    : 'none'
                "
              >
                <button
                  type="button"
                  class="sort"
                  @click="header.column.getToggleSortingHandler()?.($event)"
                >
                  <FlexRender :header="header" />
                  <span aria-hidden="true">{{
                    sort?.column === header.column.id
                      ? sortMarks[sort.direction]
                      : "↕"
                  }}</span>
                </button>
              </th>
              <th v-else scope="col"><FlexRender :header="header" /></th>
            </template>
            <th v-if="$slots.actions" scope="col">
              <span class="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in table.getRowModel().rows" :key="row.id">
            <td v-for="cell in row.getAllCells()" :key="cell.id">
              <FlexRender :cell="cell" />
            </td>
            <td v-if="$slots.actions">
              <div class="actions">
                <slot name="actions" :row="row.original" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="rows.length === 0" class="state">
        <p class="quiet">{{ empty }}</p>
      </div>
    </div>
    <PageButtons
      v-if="page"
      :page="page"
      @change="(next) => emit('pageChange', next)"
    />
  </div>
</template>
