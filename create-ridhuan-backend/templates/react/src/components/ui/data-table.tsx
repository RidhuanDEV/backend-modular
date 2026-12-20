import {
  createColumnHelper,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type Header,
  type SortDirection,
} from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { PageMeta } from "@/core/api/schemas";
import { Button } from "./button";

const features = tableFeatures({ rowPaginationFeature, rowSortingFeature });
type Features = typeof features;

export function columnsFor<Row extends object>() {
  return createColumnHelper<Features, Row>();
}

export interface Sort {
  readonly column: string;
  readonly direction: SortDirection;
}

interface DataTableProps<Row extends object> {
  /** Names the table for screen readers. */
  caption: string;
  columns: readonly ColumnDef<Features, Row>[];
  rows: readonly Row[];
  rowId: (row: Row) => string;
  empty: string;
  busy?: boolean;
  sort?: Sort | undefined;
  onSortChange?: (sort: Sort | undefined) => void;
  page?: PageMeta | undefined;
  onPageChange?: (page: number) => void;
}

const sortNames = { asc: "ascending", desc: "descending" } as const;
const sortMarks = { asc: "↑", desc: "↓" } as const;

/** The server sorts and paginates. The table only holds that state. */
export function DataTable<Row extends object>({
  caption,
  columns,
  rows,
  rowId,
  empty,
  busy = false,
  sort,
  onSortChange,
  page,
  onPageChange,
}: DataTableProps<Row>) {
  const sorting = sort
    ? [{ id: sort.column, desc: sort.direction === "desc" }]
    : [];
  const pagination = {
    pageIndex: (page?.page ?? 1) - 1,
    pageSize: page?.limit ?? Math.max(rows.length, 1),
  };
  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: rowId,
    manualPagination: true,
    manualSorting: true,
    rowCount: page?.totalItems ?? rows.length,
    state: { sorting, pagination },
    onSortingChange: (change) => {
      const [first] = typeof change === "function" ? change(sorting) : change;
      onSortChange?.(
        first && { column: first.id, direction: first.desc ? "desc" : "asc" },
      );
    },
  });

  return (
    <div className="stack">
      <div
        className="table-frame"
        role="region"
        aria-label={caption}
        tabIndex={0}
      >
        <table className="table" aria-busy={busy}>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <HeaderCell key={header.id} header={header}>
                    <table.FlexRender header={header} />
                  </HeaderCell>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getAllCells().map((cell) => (
                  <td key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="state">
            <p className="quiet">{empty}</p>
          </div>
        )}
      </div>
      {page !== undefined && onPageChange !== undefined && (
        <Pages page={page} onPageChange={onPageChange} />
      )}
    </div>
  );
}

interface HeaderCellProps<Row extends object> {
  header: Header<Features, Row>;
  children: ReactNode;
}

function HeaderCell<Row extends object>({
  header,
  children,
}: HeaderCellProps<Row>) {
  const { column } = header;
  if (!column.getCanSort()) {
    return <th scope="col">{children}</th>;
  }
  const direction = column.getIsSorted();
  return (
    <th scope="col" aria-sort={direction ? sortNames[direction] : "none"}>
      <button
        type="button"
        className="sort"
        onClick={column.getToggleSortingHandler()}
      >
        {children}
        <span aria-hidden="true">{direction ? sortMarks[direction] : "↕"}</span>
      </button>
    </th>
  );
}

interface PagesProps {
  page: PageMeta;
  onPageChange: (page: number) => void;
}

function Pages({ page, onPageChange }: PagesProps) {
  return (
    <nav className="row" aria-label="Pages">
      <Button
        variant="quiet"
        disabled={!page.hasPrevPage}
        onClick={() => {
          onPageChange(page.page - 1);
        }}
      >
        Previous
      </Button>
      <p>
        Page {page.page} of {Math.max(page.totalPages, 1)}
      </p>
      <Button
        variant="quiet"
        disabled={!page.hasNextPage}
        onClick={() => {
          onPageChange(page.page + 1);
        }}
      >
        Next
      </Button>
    </nav>
  );
}
