import type { Type } from "@angular/core";
import { Router, type CanActivateFn, type Route } from "@angular/router";
import { inject } from "@angular/core";
import { PERMISSIONS, type Access } from "@/core/api/endpoints";
import { can, safeRedirect } from "@/core/navigation";
import { profileQuery } from "./queries";
import { injectServices } from "./services";

/** Opens the page, or returns where to go instead. */
function guard(access: Access): CanActivateFn {
  return async (route, state) => {
    const { api, queryClient } = injectServices();
    const router = inject(Router);
    if (access === "public") {
      if (route.url[0]?.path !== "login") {
        return true;
      }
      // A failed check must not block signing in again.
      const isSignedIn = await api.restore().catch(() => false);
      const target = safeRedirect(route.queryParamMap.get("redirect"));
      return isSignedIn ? router.parseUrl(target) : true;
    }
    const isSignedIn = await api.restore();
    if (!isSignedIn) {
      return router.createUrlTree(["/login"], {
        queryParams: { redirect: state.url },
      });
    }
    const reply = await queryClient.query({
      ...profileQuery(api),
      staleTime: "static",
    });
    return can(reply.data, access) || router.parseUrl("/forbidden");
  };
}

/** The only way to add a page here, so every page states who may open it. */
function page(
  path: string,
  access: Access,
  loadComponent: () => Promise<Type<unknown>>,
): Route {
  return {
    path,
    pathMatch: "full",
    canActivate: [guard(access)],
    loadComponent,
  };
}

export const routes: Route[] = [
  page("login", "public", () =>
    import("@/features/session/login-page").then((m) => m.LoginPage),
  ),
  page("register", "public", () =>
    import("@/features/session/register-page").then((m) => m.RegisterPage),
  ),
  {
    path: "",
    canActivate: [guard("session")],
    loadComponent: () =>
      import("@/features/session/shell").then((m) => m.Shell),
    children: [
      page("", "session", () =>
        import("@/features/session/account-page").then((m) => m.AccountPage),
      ),
      page("forbidden", "session", () =>
        import("@/features/session/forbidden-page").then(
          (m) => m.ForbiddenPage,
        ),
      ),
      page("users", PERMISSIONS.users, () =>
        import("@/features/users/users-page").then((m) => m.UsersPage),
      ),
      page("roles", PERMISSIONS.roles, () =>
        import("@/features/roles/roles-page").then((m) => m.RolesPage),
      ),
      page("permissions", PERMISSIONS.permissions, () =>
        import("@/features/permissions/permissions-page").then(
          (m) => m.PermissionsPage,
        ),
      ),
      // @feature:notifications:start
      page("notifications", "session", () =>
        import("@/features/notifications/notifications-page").then(
          (m) => m.NotificationsPage,
        ),
      ),
      // @feature:notifications:end
    ],
  },
  page("**", "public", () =>
    import("@/features/session/not-found-page").then((m) => m.NotFoundPage),
  ),
];
