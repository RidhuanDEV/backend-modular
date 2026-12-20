import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PERMISSIONS } from "@/core/api/endpoints";
import { userListQuery } from "@/core/api/schemas";
import { requireAccess } from "@/features/session/require";
import { UsersPage } from "@/features/users/users-page";

const { page, search, sortBy, orderBy } = userListQuery.shape;

export const Route = createFileRoute("/_app/users")({
  // The address holds the list state. An invalid part falls back to its default.
  validateSearch: z.object({
    page: page.optional().catch(undefined),
    search: search.catch(undefined),
    sortBy: sortBy.catch(undefined),
    orderBy: orderBy.catch(undefined),
  }),
  beforeLoad: requireAccess(PERMISSIONS.users),
  component: UsersRoute,
});

function UsersRoute() {
  const state = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <UsersPage
      state={state}
      onStateChange={(next) => navigate({ search: next })}
    />
  );
}
