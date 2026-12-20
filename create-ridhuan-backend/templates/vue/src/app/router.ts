import { shallowRef, type ShallowRef } from "vue";
import {
  createRouter,
  type RouteLocationNormalized,
  type RouteLocationRaw,
  type RouterHistory,
  type RouteRecordRaw,
} from "vue-router";
import { PERMISSIONS, type Access } from "@/core/api/endpoints";
import { can, safeRedirect } from "@/core/navigation";
import { profileQuery } from "./queries";
import type { Services } from "./services";

declare module "vue-router" {
  interface RouteMeta {
    /** Every route states who may open it. The guard refuses a route without it. */
    access?: Access;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: "/login",
    component: () => import("@/features/session/LoginPage.vue"),
    meta: { access: "public" },
  },
  {
    path: "/register",
    component: () => import("@/features/session/RegisterPage.vue"),
    meta: { access: "public" },
  },
  {
    path: "/",
    component: () => import("@/features/session/AppShell.vue"),
    children: [
      {
        path: "",
        component: () => import("@/features/session/AccountPage.vue"),
        meta: { access: "session" },
      },
      {
        path: "forbidden",
        component: () => import("@/features/session/ForbiddenPage.vue"),
        meta: { access: "session" },
      },
      {
        path: "users",
        component: () => import("@/features/users/UsersPage.vue"),
        meta: { access: PERMISSIONS.users },
      },
      {
        path: "roles",
        component: () => import("@/features/roles/RolesPage.vue"),
        meta: { access: PERMISSIONS.roles },
      },
      {
        path: "permissions",
        component: () => import("@/features/permissions/PermissionsPage.vue"),
        meta: { access: PERMISSIONS.permissions },
      },
      // @feature:notifications:start
      {
        path: "notifications",
        component: () =>
          import("@/features/notifications/NotificationsPage.vue"),
        meta: { access: "session" },
      },
      // @feature:notifications:end
    ],
  },
  {
    path: "/:path(.*)*",
    component: () => import("@/features/session/NotFoundPage.vue"),
    meta: { access: "public" },
  },
];

/** Returns where to go instead, or true to open the page. */
async function guard(
  { api, queryClient }: Services,
  to: RouteLocationNormalized,
): Promise<RouteLocationRaw | true> {
  const { access } = to.meta;
  if (access === undefined) {
    throw new Error(`The route ${to.path} has no access rule`);
  }
  if (access === "public") {
    if (to.path !== "/login") {
      return true;
    }
    // A failed check must not block signing in again.
    const isSignedIn = await api.restore().catch(() => false);
    return isSignedIn ? safeRedirect(to.query["redirect"]) : true;
  }
  const isSignedIn = await api.restore();
  if (!isSignedIn) {
    return { path: "/login", query: { redirect: to.fullPath } };
  }
  const reply = await queryClient.query({
    ...profileQuery(api),
    staleTime: "static",
  });
  return can(reply.data, access) ? true : "/forbidden";
}

export interface NavigationFailure {
  readonly error: Error;
  readonly path: string;
}

export function createAppRouter(services: Services, history: RouterHistory) {
  const router = createRouter({ history, routes });
  const failure: ShallowRef<NavigationFailure | null> = shallowRef(null);
  router.beforeEach((to) => {
    failure.value = null;
    return guard(services, to);
  });
  router.onError((reason: unknown, to) => {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    failure.value = { error, path: to.fullPath };
  });
  services.session.onEnd(() => {
    const { meta, fullPath } = router.currentRoute.value;
    if (meta.access !== "public") {
      void router.push({ path: "/login", query: { redirect: fullPath } });
    }
  });
  return { router, failure };
}
