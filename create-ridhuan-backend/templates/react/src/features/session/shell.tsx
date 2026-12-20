import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useProfile } from "@/app/queries";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { describeError } from "@/core/api/errors";
import { can, navigation } from "@/core/navigation";
// @feature:notifications:start
import { NotificationBell } from "@/features/notifications/notification-bell";
// @feature:notifications:end

export function Shell({ children }: { children: ReactNode }) {
  const { api, notices } = useServices();
  const profile = useProfile();
  const logout = useMutation({
    mutationFn: () => api.logout(),
    onError: (error) => {
      notices.danger(describeError(error));
    },
  });
  const items = navigation.filter((item) => can(profile, item.access));

  return (
    <div className="shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="sidebar">
        <div className="brand-row">
          <p className="brand">Admin</p>
          {/* @feature:notifications:start */}
          <NotificationBell />
          {/* @feature:notifications:end */}
        </div>
        <nav aria-label="Main">
          {items.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="nav-link"
              activeOptions={{ exact: true, includeSearch: false }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="account">
          <p>{profile.email}</p>
          <Button
            variant="quiet"
            disabled={logout.isPending}
            onClick={() => {
              logout.mutate();
            }}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main id="content" className="content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
