import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { injectQuery } from "@tanstack/angular-query";
import { injectAction } from "@/app/queries";
import { injectServices } from "@/app/services";
import { DeleteDialog } from "@/components/delete-dialog";
import { NameDialog } from "@/components/name-dialog";
import { QueryState } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { columnsFor, DataTable } from "@/components/ui/data-table";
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

@Component({
  selector: "app-permissions-page",
  imports: [Button, DataTable, DeleteDialog, NameDialog, QueryState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <header class="page-header">
      <h1>Permissions</h1>
      <button type="button" appButton (click)="open.set({ kind: 'new' })">
        Add permission
      </button>
    </header>
    @if (permissions.data(); as rows) {
      <app-data-table
        caption="Permissions"
        [columns]="columns"
        [rows]="rows"
        [rowId]="rowId"
        empty="No permissions yet."
      >
        <ng-template #actions let-permission>
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Rename ' + permission.name"
            (click)="open.set({ kind: 'rename', permission })"
          >
            Rename
          </button>
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Delete ' + permission.name"
            (click)="open.set({ kind: 'delete', permission })"
          >
            Delete
          </button>
        </ng-template>
      </app-data-table>
    } @else {
      <app-query-state [query]="permissions" loading="Loading permissions" />
    }
    @let dialog = open();
    @if (dialog.kind === "new") {
      <app-name-dialog
        heading="Add permission"
        submit="Add permission"
        hint="Backend code checks this name, for example manage_invoices."
        [schema]="permissionName"
        [failure]="create.error()"
        [save]="add"
        (closed)="close()"
      />
    } @else if (dialog.kind === "rename") {
      <app-name-dialog
        [heading]="'Rename ' + dialog.permission.name"
        submit="Save"
        [schema]="permissionName"
        [initial]="dialog.permission.name"
        [failure]="rename.error()"
        [save]="renaming(dialog.permission.id)"
        (closed)="close()"
      />
    } @else if (dialog.kind === "delete") {
      <app-delete-dialog
        heading="Delete permission"
        [name]="dialog.permission.name"
        [busy]="remove.isPending()"
        [failure]="remove.error()"
        [remove]="removal(dialog.permission.id)"
        (closed)="close()"
      >
        Delete {{ dialog.permission.name }}? Every role loses it.
      </app-delete-dialog>
    }
  `,
})
export class PermissionsPage {
  private readonly api = injectServices().api;
  protected readonly permissionName = permissionName;
  protected readonly columns = columns;
  protected readonly rowId = (permission: Permission): string => permission.id;
  protected readonly open = signal<Open>({ kind: "none" });
  protected readonly permissions = injectQuery(() =>
    listAll(this.api, endpoints.permissions.list),
  );
  protected readonly create = injectAction(endpoints.permissions.create);
  protected readonly rename = injectAction(endpoints.permissions.rename);
  protected readonly remove = injectAction(endpoints.permissions.remove);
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
