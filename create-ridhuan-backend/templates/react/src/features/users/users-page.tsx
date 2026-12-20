import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useAction, useProfile } from "@/app/queries";
import { useServices } from "@/app/services";
import { DeleteDialog } from "@/components/item-dialogs";
import { QueryView } from "@/components/query-view";
import { Button } from "@/components/ui/button";
import { columnsFor, DataTable } from "@/components/ui/data-table";
import { settled, useAppForm } from "@/components/ui/form";
import { endpoints, PERMISSIONS } from "@/core/api/endpoints";
import { queryFor } from "@/core/api/queries";
import type { User, UserListQuery } from "@/core/api/schemas";
import { can } from "@/core/navigation";
import { EditUser, NewUser } from "./user-dialogs";

const PAGE_SIZE = 10;

/** List state from the address. A missing page means the first one. */
export type UserListState = {
  [Key in Exclude<keyof UserListQuery, "limit">]?:
    UserListQuery[Key] | undefined;
};

interface UsersPageProps {
  state: UserListState;
  onStateChange: (state: UserListState) => Promise<void>;
}

type Open =
  | { readonly kind: "none" | "new" }
  | { readonly kind: "edit" | "delete"; readonly user: User };

const column = columnsFor<User>();

export function UsersPage({ state, onStateChange }: UsersPageProps) {
  const { api } = useServices();
  const profile = useProfile();
  const [open, setOpen] = useState<Open>({ kind: "none" });
  const query = { ...state, page: state.page ?? 1, limit: PAGE_SIZE };
  const users = useQuery({
    ...queryFor(api, endpoints.users.list, { query }),
    placeholderData: keepPreviousData,
  });
  const remove = useAction(endpoints.users.remove);
  const columns = useMemo(() => userColumns(profile.id, setOpen), [profile.id]);
  // Choosing a role needs the role list, which has its own permission.
  const canChooseRole = can(profile, PERMISSIONS.roles);

  const close = () => {
    remove.reset();
    setOpen({ kind: "none" });
  };
  const sort = state.sortBy && {
    column: state.sortBy,
    direction: state.orderBy ?? "asc",
  };

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Users</h1>
        {canChooseRole && (
          <Button
            onClick={() => {
              setOpen({ kind: "new" });
            }}
          >
            Add user
          </Button>
        )}
      </header>
      <SearchForm
        key={state.search}
        initial={state.search ?? ""}
        onSearch={(search) =>
          onStateChange({
            ...state,
            page: undefined,
            search: search || undefined,
          })
        }
      />
      <QueryView query={users} loading="Loading users">
        {({ data, meta }) => (
          <DataTable
            caption="Users"
            columns={columns}
            rows={data}
            rowId={(user) => user.id}
            empty={
              state.search
                ? `No user matches "${state.search}".`
                : "No users yet."
            }
            busy={users.isPlaceholderData}
            sort={sort}
            onSortChange={(next) =>
              void onStateChange({
                ...state,
                page: undefined,
                sortBy: next && "email",
                orderBy: next?.direction,
              })
            }
            page={meta}
            onPageChange={(page) => void onStateChange({ ...state, page })}
          />
        )}
      </QueryView>
      {open.kind === "new" && <NewUser onClose={close} />}
      {open.kind === "edit" && (
        <EditUser
          user={open.user}
          canChooseRole={canChooseRole}
          onClose={close}
        />
      )}
      {open.kind === "delete" && (
        <DeleteDialog
          title="Delete user"
          name={open.user.email}
          consequence={`${open.user.email} can no longer sign in. You cannot undo this here.`}
          pending={remove.isPending}
          failure={remove.error}
          onDelete={() => remove.mutateAsync({ params: { id: open.user.id } })}
          onClose={close}
        />
      )}
    </div>
  );
}

function userColumns(ownId: string, onOpen: (open: Open) => void) {
  return column.columns([
    column.accessor("email", { header: "Email" }),
    column.accessor((user) => user.role.name, {
      id: "role",
      header: "Role",
      enableSorting: false,
    }),
    column.display({
      id: "actions",
      header: () => <span className="visually-hidden">Actions</span>,
      cell: ({ row: { original: user } }) => (
        <div className="actions">
          <Button
            variant="quiet"
            aria-label={`Edit ${user.email}`}
            onClick={() => {
              onOpen({ kind: "edit", user });
            }}
          >
            Edit
          </Button>
          <Button
            variant="quiet"
            aria-label={`Delete ${user.email}`}
            disabled={user.id === ownId}
            onClick={() => {
              onOpen({ kind: "delete", user });
            }}
          >
            Delete
          </Button>
        </div>
      ),
    }),
  ]);
}

interface SearchFormProps {
  initial: string;
  onSearch: (search: string) => Promise<void>;
}

function SearchForm({ initial, onSearch }: SearchFormProps) {
  const form = useAppForm({
    defaultValues: { search: initial },
    onSubmit: ({ value }) => settled(onSearch(value.search.trim())),
  });
  return (
    <div role="search">
      <form.AppForm>
        <form.Frame submit="Search" failure={null}>
          <form.AppField name="search">
            {(field) => <field.Text label="Search by email" type="search" />}
          </form.AppField>
        </form.Frame>
      </form.AppForm>
    </div>
  );
}
