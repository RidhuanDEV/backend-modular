import { createFileRoute } from "@tanstack/react-router";
import { PERMISSIONS } from "@/core/api/endpoints";
import { PermissionsPage } from "@/features/permissions/permissions-page";
import { requireAccess } from "@/features/session/require";

export const Route = createFileRoute("/_app/permissions")({
  beforeLoad: requireAccess(PERMISSIONS.permissions),
  component: PermissionsPage,
});
