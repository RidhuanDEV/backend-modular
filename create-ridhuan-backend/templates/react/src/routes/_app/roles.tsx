import { createFileRoute } from "@tanstack/react-router";
import { PERMISSIONS } from "@/core/api/endpoints";
import { RolesPage } from "@/features/roles/roles-page";
import { requireAccess } from "@/features/session/require";

export const Route = createFileRoute("/_app/roles")({
  beforeLoad: requireAccess(PERMISSIONS.roles),
  component: RolesPage,
});
