import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  untracked,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { injectServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import { summarizeUnread } from "@/core/inbox";
import { followNotifications } from "@/core/live";
import { injectInbox } from "./inbox";
import { InboxItem } from "./inbox-item";

/** Shows unread notifications and announces new ones. Use it once. */
@Component({
  selector: "app-notification-bell",
  imports: [Button, InboxItem, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      appButton="icon"
      [attr.aria-label]="summary().label"
      popovertarget="notification-panel"
    >
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
        <path d="M10 20.5a2 2 0 0 0 4 0" />
      </svg>
      @if (summary().badge) {
        <span class="badge">{{ summary().badge }}</span>
      }
    </button>
    <section
      #panel
      id="notification-panel"
      popover="auto"
      aria-label="Unread notifications"
      class="bell-panel"
    >
      <div class="stack">
        <div>
          @for (item of summary().latest; track item.id) {
            <app-inbox-item [item]="item" />
          } @empty {
            <p class="quiet">Nothing new.</p>
          }
        </div>
        <a routerLink="/notifications" (click)="panel.hidePopover()">
          See all notifications
        </a>
      </div>
    </section>
  `,
})
export class NotificationBell {
  private readonly services = injectServices();
  private readonly inbox = injectInbox();
  protected readonly summary = computed(() =>
    summarizeUnread(this.inbox.data()?.data ?? []),
  );

  constructor() {
    const stop = new AbortController();
    inject(DestroyRef).onDestroy(() => {
      stop.abort();
    });
    const start = effect(() => {
      const reply = this.inbox.data();
      if (reply !== undefined) {
        start.destroy();
        untracked(() => {
          this.follow(reply.data[0]?.id, stop.signal);
        });
      }
    });
  }

  private follow(after: string | undefined, signal: AbortSignal): void {
    const { api, notices, queryClient } = this.services;
    void followNotifications(api, {
      after,
      signal,
      onArrival: ({ title }) => {
        notices.success(`New notification: ${title}`);
        void refreshAfter(queryClient, endpoints.notifications.send);
      },
    });
  }
}
