import { NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  input,
  output,
  TemplateRef,
} from "@angular/core";
import {
  createColumnHelper,
  FlexRender,
  injectTable,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  type ColumnDef,
} from "@tanstack/angular-table";
import type { PageMeta } from "@/core/api/schemas";
import { PageButtons } from "./page-buttons";

const features = tableFeatures({ rowPaginationFeature, rowSortingFeature });
type Features = typeof features;

export function columnsFor<Row extends object>() {
  return createColumnHelper<Features, Row>();
}

export interface Sort {
  readonly column: string;
  readonly direction: "asc" | "desc";
}

const sortNames = { asc: "ascending", desc: "descending" } as const;
const sortMarks = { asc: "↑", desc: "↓" } as const;

/**
 * The server sorts and paginates. The table only holds that state. A template
 * named `actions` adds a last column: `<ng-template #actions let-row>`.
 */
@Component({
  selector: "app-data-table",
  imports: [FlexRender, NgTemplateOutlet, PageButtons],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <div
      class="table-frame"
      role="region"
      tabindex="0"
      [attr.aria-label]="caption()"
    >
      <table class="table" [attr.aria-busy]="busy()">
        <caption class="visually-hidden">
          {{
            caption()
          }}
        </caption>
        <thead>
          @for (group of table.getHeaderGroups(); track group.id) {
            <tr>
              @for (header of group.headers; track header.id) {
                @if (header.column.getCanSort()) {
                  <th scope="col" [attr.aria-sort]="sortName(header.column.id)">
                    <button
                      type="button"
                      class="sort"
                      (click)="
                        header.column.getToggleSortingHandler()?.($event)
                      "
                    >
                      <ng-container *flexRenderHeader="header; let text">{{
                        text
                      }}</ng-container>
                      <span aria-hidden="true">{{
                        sortMark(header.column.id)
                      }}</span>
                    </button>
                  </th>
                } @else {
                  <th scope="col">
                    <ng-container *flexRenderHeader="header; let text">{{
                      text
                    }}</ng-container>
                  </th>
                }
              }
              @if (actions()) {
                <th scope="col">
                  <span class="visually-hidden">Actions</span>
                </th>
              }
            </tr>
          }
        </thead>
        <tbody>
          @for (row of table.getRowModel().rows; track row.id) {
            <tr>
              @for (cell of row.getAllCells(); track cell.id) {
                <td>
                  <ng-container *flexRenderCell="cell; let text">{{
                    text
                  }}</ng-container>
                </td>
              }
              @if (actions(); as template) {
                <td>
                  <div class="actions">
                    <ng-container
                      [ngTemplateOutlet]="template"
                      [ngTemplateOutletContext]="{ $implicit: row.original }"
                    />
                  </div>
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
      @if (rows().length === 0) {
        <div class="state">
          <p class="quiet">{{ empty() }}</p>
        </div>
      }
    </div>
    @if (page(); as meta) {
      <app-page-buttons [page]="meta" (pageChange)="pageChange.emit($event)" />
    }
  `,
})
export class DataTable<Row extends object> {
  /** Names the table for screen readers. */
  readonly caption = input.required<string>();
  readonly columns = input.required<readonly ColumnDef<Features, Row>[]>();
  readonly rows = input.required<readonly Row[]>();
  readonly rowId = input.required<(row: Row) => string>();
  readonly empty = input.required<string>();
  readonly busy = input(false);
  readonly sort = input<Sort>();
  readonly page = input<PageMeta>();
  readonly sortChange = output<Sort | undefined>();
  readonly pageChange = output<number>();
  protected readonly actions = contentChild("actions", { read: TemplateRef });

  private readonly sorting = computed(() => {
    const sort = this.sort();
    return sort ? [{ id: sort.column, desc: sort.direction === "desc" }] : [];
  });
  private readonly pagination = computed(() => ({
    pageIndex: (this.page()?.page ?? 1) - 1,
    pageSize: this.page()?.limit ?? Math.max(this.rows().length, 1),
  }));

  protected readonly table = injectTable<Features, Row>(() => ({
    features,
    columns: this.columns(),
    data: this.rows(),
    getRowId: this.rowId(),
    manualPagination: true,
    manualSorting: true,
    rowCount: this.page()?.totalItems ?? this.rows().length,
    state: { sorting: this.sorting(), pagination: this.pagination() },
    onSortingChange: (change) => {
      const sorting = this.sorting();
      const [first] = typeof change === "function" ? change(sorting) : change;
      this.sortChange.emit(
        first && { column: first.id, direction: first.desc ? "desc" : "asc" },
      );
    },
  }));

  protected sortName(column: string): string {
    const sort = this.sort();
    return sort?.column === column ? sortNames[sort.direction] : "none";
  }

  protected sortMark(column: string): string {
    const sort = this.sort();
    return sort?.column === column ? sortMarks[sort.direction] : "↕";
  }
}
