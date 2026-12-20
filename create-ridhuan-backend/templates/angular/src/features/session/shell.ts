import { ChangeDetectionStrategy, Component, computed } from "@angular/core";
import { RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { injectMutation } from "@tanstack/angular-query";
import { injectProfile } from "@/app/queries";
import { injectServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { describeError } from "@/core/api/errors";
import { can, navigation } from "@/core/navigation";
// @feature:notifications:start
import { NotificationBell } from "@/features/notifications/notification-bell";
// @feature:notifications:end

@Component({
  selector: "app-shell",
  // prettier-ignore
  imports: [
    Button,
    // @feature:notifications:start
    NotificationBell,
    // @feature:notifications:end
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "shell" },
  template: `
    <a class="skip" href="#content">Skip to content</a>
    <header class="sidebar">
      <div class="brand-row">
        <p class="brand">Admin</p>
        <!-- @feature:notifications:start -->
        <app-notification-bell />
        <!-- @feature:notifications:end -->
      </div>
      <nav aria-label="Main">
        @for (item of items(); track item.path) {
          <a
            class="nav-link"
            [routerLink]="item.path"
            routerLinkActive=""
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="activeOptions"
          >
            {{ item.label }}
          </a>
        }
      </nav>
      <div class="account">
        <p>{{ profile().email }}</p>
        <button
          type="button"
          appButton="quiet"
          [disabled]="logout.isPending()"
          (click)="logout.mutate()"
        >
          Sign out
        </button>
      </div>
    </header>
    <main id="content" class="content" tabindex="-1"><router-outlet /></main>
  `,
})
export class Shell {
  private readonly services = injectServices();
  protected readonly profile = injectProfile();
  protected readonly items = computed(() =>
    navigation.filter((item) => can(this.profile(), item.access)),
  );
  protected readonly activeOptions = {
    paths: "exact",
    queryParams: "ignored",
    fragment: "ignored",
    matrixParams: "ignored",
  } as const;
  protected readonly logout = injectMutation(() => ({
    mutationFn: () => this.services.api.logout(),
    onError: (error) => {
      this.services.notices.danger(describeError(error));
    },
  }));
}
