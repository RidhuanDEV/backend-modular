import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import { DeleteDialog, NameDialog } from "@/components/item-dialogs";
import { QueryView } from "@/components/query-view";
import { Button } from "@/components/ui/button";
import { columnsFor, DataTable } from "@/components/ui/data-table";
import { endpoints } from "@/core/api/endpoints";
import { listAll } from "@/core/api/queries";
import { permissionName, type Permission } from "@/core/api/schemas";

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "rename" | "delete"; readonly permission: Permission };

const column = columnsFor<Permission>();

export function PermissionsPage() {
  const { api } = useServices();
  const [open, setOpen] = useState<Open>({ kind: "none" });
  const permissions = useQuery(listAll(api, endpoints.permissions.list));
  const create = useAction(endpoints.permissions.create);
  const rename = useAction(endpoints.permissions.rename);
  const remove = useAction(endpoints.permissions.remove);
  const columns = useMemo(() => permissionColumns(setOpen), []);

  const close = () => {
    for (const action of [create, rename, remove]) {
      action.reset();
    }
    setOpen({ kind: "none" });
  };

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Permissions</h1>
        <Button
          onClick={() => {
            setOpen({ kind: "new" });
          }}
        >
          Add permission
        </Button>
      </header>
      <QueryView query={permissions} loading="Loading permissions">
        {(rows) => (
          <DataTable
            caption="Permissions"
            columns={columns}
            rows={rows}
            rowId={(permission) => permission.id}
            empty="No permissions yet."
          />
        )}
      </QueryView>
      {open.kind === "new" && (
        <NameDialog
          title="Add permission"
          submit="Add permission"
          schema={permissionName}
          hint="Backend code checks this name, for example manage_invoices."
          failure={create.error}
          onSave={(body) => create.mutateAsync({ body })}
          onClose={close}
        />
      )}
      {open.kind === "rename" && (
        <NameDialog
          title={`Rename ${open.permission.name}`}
          submit="Save"
          schema={permissionName}
          initial={open.permission.name}
          failure={rename.error}
          onSave={(body) =>
            rename.mutateAsync({ params: { id: open.permission.id }, body })
          }
          onClose={close}
        />
      )}
      {open.kind === "delete" && (
        <DeleteDialog
          title="Delete permission"
          name={open.permission.name}
          consequence={`Delete ${open.permission.name}? Every role loses it.`}
          pending={remove.isPending}
          failure={remove.error}
          onDelete={() =>
            remove.mutateAsync({ params: { id: open.permission.id } })
          }
          onClose={close}
        />
      )}
    </div>
  );
}

function permissionColumns(onOpen: (open: Open) => void) {
  return column.columns([
    column.accessor("name", { header: "Name", enableSorting: false }),
    column.display({
      id: "actions",
      header: () => <span className="visually-hidden">Actions</span>,
      cell: ({ row: { original: permission } }) => (
        <div className="actions">
          <Button
            variant="quiet"
            aria-label={`Rename ${permission.name}`}
            onClick={() => {
              onOpen({ kind: "rename", permission });
            }}
          >
            Rename
          </Button>
          <Button
            variant="quiet"
            aria-label={`Delete ${permission.name}`}
            onClick={() => {
              onOpen({ kind: "delete", permission });
            }}
          >
            Delete
          </Button>
        </div>
      ),
    }),
  ]);
}
