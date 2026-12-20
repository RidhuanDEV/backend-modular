import {
  createColumnHelper,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
} from "@tanstack/vue-table";

export const features = tableFeatures({
  rowPaginationFeature,
  rowSortingFeature,
});
export type Features = typeof features;

export function columnsFor<Row extends object>() {
  return createColumnHelper<Features, Row>();
}

export interface Sort {
  readonly column: string;
  readonly direction: "asc" | "desc";
}
