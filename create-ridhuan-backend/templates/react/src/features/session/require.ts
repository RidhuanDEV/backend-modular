import { redirect } from "@tanstack/react-router";
import type { Access } from "@/core/api/endpoints";
import type { Profile } from "@/core/api/schemas";
import { can } from "@/core/navigation";

/** Route guard for a permission. The backend still checks every request. */
export function requireAccess(access: Access) {
  return ({ context }: { readonly context: { readonly profile: Profile } }) => {
    if (!can(context.profile, access)) {
      throw redirect({ to: "/forbidden" });
    }
  };
}
