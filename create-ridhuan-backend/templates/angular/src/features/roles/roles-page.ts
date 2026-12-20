import {
  ChangeDetectionStrategy,
  Component,
  computed,
  signal,
} from "@angular/core";
import { injectQuery } from "@tanstack/angular-query";
import { injectAction, injectProfile } from "@/app/queries";
import { injectServices } from "@/app/services";
import { DeleteDialog } from "@/components/delete-dialog";
import { NameDialog } from "@/components/name-dialog";
import { QueryState } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { columnsFor, DataTable } from "@/components/ui/data-table";
import { endpoints, PERMISSIONS } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { roleName, type NameInput, type Role } from "@/core/api/schemas";
import { can } from "@/core/navigation";
import { GrantsDialog } from "./grants-dialog";

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "rename" | "grants" | "delete"; readonly role: Role };

function grantNames(role: Role): string {
  const names = role.permissions.map((permission) => permission.name).sort();
  return names.length > 0 ? names.join(", ") : "None";
}

const column = columnsFor<Role>();
const columns = column.columns([
  column.accessor("name", { header: "Name", enableSorting: false }),
  column.accessor((role) => grantNames(role), {
    id: "permissions",
    header: "Permissions",
    enableSorting: false,
  }),
]);

@Component({
  selector: "app-roles-page",
  imports: [
    Button,
    DataTable,
    DeleteDialog,
    GrantsDialog,
    NameDialog,
    QueryState,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <header class="page-header">
      <h1>Roles</h1>
      <button type="button" appButton (click)="open.set({ kind: 'new' })">
        Add role
      </button>
    </header>
    @if (roles.data(); as rows) {
      <app-data-table
        caption="Roles"
        [columns]="columns"
        [rows]="rows"
        [rowId]="rowId"
        empty="No roles yet."
      >
        <ng-template #actions let-role>
          @if (canGrant()) {
            <button
              type="button"
              appButton="quiet"
              [attr.aria-label]="'Permissions of ' + role.name"
              (click)="open.set({ kind: 'grants', role })"
            >
              Permissions
            </button>
          }
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Rename ' + role.name"
            (click)="open.set({ kind: 'rename', role })"
          >
            Rename
          </button>
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Delete ' + role.name"
            (click)="open.set({ kind: 'delete', role })"
          >
            Delete
          </button>
        </ng-template>
      </app-data-table>
    } @else {
      <app-query-state [query]="roles" loading="Loading roles" />
    }
    @let dialog = open();
    @if (dialog.kind === "new") {
      <app-name-dialog
        heading="Add role"
        submit="Add role"
        [schema]="roleName"
        [failure]="create.error()"
        [save]="add"
        (closed)="close()"
      />
    } @else if (dialog.kind === "rename") {
      <app-name-dialog
        [heading]="'Rename ' + dialog.role.name"
        submit="Save"
        [schema]="roleName"
        [initial]="dialog.role.name"
        [failure]="rename.error()"
        [save]="renaming(dialog.role.id)"
        (closed)="close()"
      />
    } @else if (dialog.kind === "grants") {
      <app-grants-dialog [role]="dialog.role" (closed)="close()" />
    } @else if (dialog.kind === "delete") {
      <app-delete-dialog
        heading="Delete role"
        [name]="dialog.role.name"
        [busy]="remove.isPending()"
        [failure]="remove.error()"
        [remove]="removal(dialog.role.id)"
        (closed)="close()"
      >
        Delete {{ dialog.role.name }}? A role that still has users cannot be
        deleted.
      </app-delete-dialog>
    }
  `,
})
export class RolesPage {
  private readonly api = injectServices().api;
  private readonly profile = injectProfile();
  protected readonly roleName = roleName;
  protected readonly columns = columns;
  protected readonly rowId = (role: Role): string => role.id;
  protected readonly open = signal<Open>({ kind: "none" });
  protected readonly roles = injectQuery(() =>
    listAll(this.api, endpoints.roles.list),
  );
  protected readonly create = injectAction(endpoints.roles.create);
  protected readonly rename = injectAction(endpoints.roles.rename);
  protected readonly remove = injectAction(endpoints.roles.remove);
  // The permission list has its own permission.
  protected readonly canGrant = computed(() =>
    can(this.profile(), PERMISSIONS.permissions),
  );
  protected readonly add = (body: NameInput) =>
    this.create.mutateAsync({ body });

  protected renaming(id: string): (body: NameInput) => Promise<unknown> {
    return (body) => this.rename.mutateAsync({ params: { id }, body });
  }

  protected removal(id: string): () => Promise<unknown> {
    return () => this.remove.mutateAsync({ params: { id } });
  }

  protected close(): void {
    for (const action of [this.create, this.rename, this.remove]) {
      action.reset();
    }
    this.open.set({ kind: "none" });
  }
}
