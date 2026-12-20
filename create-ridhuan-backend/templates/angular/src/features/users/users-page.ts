import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, type Params } from "@angular/router";
import { injectQuery, keepPreviousData } from "@tanstack/angular-query";
import { injectAction, injectProfile } from "@/app/queries";
import { injectServices } from "@/app/services";
import { DeleteDialog } from "@/components/delete-dialog";
import { QueryState } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { columnsFor, DataTable, type Sort } from "@/components/ui/data-table";
import { endpoints, PERMISSIONS } from "@/core/api/endpoints";
import { queryFor } from "@/core/api/queries";
import type { User } from "@/core/api/schemas";
import { can } from "@/core/navigation";
import { EditUser } from "./edit-user";
import { NewUser } from "./new-user";
import { SearchForm } from "./search-form";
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

@Component({
  selector: "app-users-page",
  imports: [
    Button,
    DataTable,
    DeleteDialog,
    EditUser,
    NewUser,
    QueryState,
    SearchForm,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <header class="page-header">
      <h1>Users</h1>
      @if (canChooseRole()) {
        <button type="button" appButton (click)="open.set({ kind: 'new' })">
          Add user
        </button>
      }
    </header>
    <app-search-form
      [initial]="state().search ?? ''"
      (searchChange)="go({ page: null, search: $event || null })"
    />
    @if (users.data(); as reply) {
      <app-data-table
        caption="Users"
        [columns]="columns"
        [rows]="reply.data"
        [rowId]="rowId"
        [empty]="empty()"
        [busy]="users.isPlaceholderData()"
        [sort]="sort()"
        [page]="reply.meta"
        (sortChange)="changeSort($event)"
        (pageChange)="go({ page: $event })"
      >
        <ng-template #actions let-user>
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Edit ' + user.email"
            (click)="open.set({ kind: 'edit', user })"
          >
            Edit
          </button>
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Delete ' + user.email"
            [disabled]="user.id === profile().id"
            (click)="open.set({ kind: 'delete', user })"
          >
            Delete
          </button>
        </ng-template>
      </app-data-table>
    } @else {
      <app-query-state [query]="users" loading="Loading users" />
    }
    @let dialog = open();
    @if (dialog.kind === "new") {
      <app-new-user (closed)="close()" />
    } @else if (dialog.kind === "edit") {
      <app-edit-user
        [user]="dialog.user"
        [canChooseRole]="canChooseRole()"
        (closed)="close()"
      />
    } @else if (dialog.kind === "delete") {
      <app-delete-dialog
        heading="Delete user"
        [name]="dialog.user.email"
        [busy]="action.isPending()"
        [failure]="action.error()"
        [remove]="removal(dialog.user.id)"
        (closed)="close()"
      >
        {{ dialog.user.email }} can no longer sign in. You cannot undo this
        here.
      </app-delete-dialog>
    }
  `,
})
export class UsersPage {
  private readonly api = injectServices().api;
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParams, {
    initialValue: this.route.snapshot.queryParams,
  });

  protected readonly columns = columns;
  protected readonly rowId = (user: User): string => user.id;
  protected readonly profile = injectProfile();
  protected readonly open = signal<Open>({ kind: "none" });
  protected readonly action = injectAction(endpoints.users.remove);
  protected readonly state = computed(() => userListState.parse(this.params()));
  protected readonly users = injectQuery(() => ({
    ...queryFor(this.api, endpoints.users.list, {
      query: { ...this.state(), limit: PAGE_SIZE },
    }),
    placeholderData: keepPreviousData,
  }));
  // Choosing a role needs the role list, which has its own permission.
  protected readonly canChooseRole = computed(() =>
    can(this.profile(), PERMISSIONS.roles),
  );
  protected readonly sort = computed((): Sort | undefined => {
    const { sortBy, orderBy = "asc" } = this.state();
    return sortBy && { column: sortBy, direction: orderBy };
  });
  protected readonly empty = computed(() => {
    const { search } = this.state();
    return search ? `No user matches "${search}".` : "No users yet.";
  });

  /** A null value removes the parameter from the address. */
  protected go(queryParams: Params): void {
    void this.router.navigate([], {
      queryParams,
      queryParamsHandling: "merge",
    });
  }

  protected changeSort(sort: Sort | undefined): void {
    const sortBy = sort ? "email" : null;
    this.go({ page: null, sortBy, orderBy: sort?.direction ?? null });
  }

  protected removal(id: string): () => Promise<unknown> {
    return () => this.action.mutateAsync({ params: { id } });
  }

  protected close(): void {
    this.action.reset();
    this.open.set({ kind: "none" });
  }
}
