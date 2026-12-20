import {
  ChangeDetectionStrategy,
  Component,
  computed,
  signal,
} from "@angular/core";
import { injectProfile } from "@/app/queries";
import { QueryState } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { PERMISSIONS } from "@/core/api/endpoints";
import { can } from "@/core/navigation";
import { injectInbox } from "./inbox";
import { InboxItem } from "./inbox-item";
import { NewNotification } from "./new-notification";

@Component({
  selector: "app-notifications-page",
  imports: [Button, InboxItem, NewNotification, QueryState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <header class="page-header">
      <h1>Notifications</h1>
      @if (canSend()) {
        <button type="button" appButton (click)="isWriting.set(true)">
          Write notification
        </button>
      }
    </header>
    @if (inbox.data(); as reply) {
      <section class="panel" aria-label="Inbox">
        @for (item of reply.data; track item.id) {
          <app-inbox-item [item]="item" />
        } @empty {
          <p class="quiet">Nothing here yet.</p>
        }
      </section>
    } @else {
      <app-query-state [query]="inbox" loading="Loading notifications" />
    }
    @if (isWriting()) {
      <app-new-notification (closed)="isWriting.set(false)" />
    }
  `,
})
export class NotificationsPage {
  private readonly profile = injectProfile();
  protected readonly isWriting = signal(false);
  protected readonly inbox = injectInbox();
  // The recipient is looked up in the user list, which has its own permission.
  protected readonly canSend = computed(
    () =>
      can(this.profile(), PERMISSIONS.notifications) &&
      can(this.profile(), PERMISSIONS.users),
  );
}
