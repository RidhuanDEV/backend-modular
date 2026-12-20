import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from "@angular/core";
import { injectAction } from "@/app/queries";
import { injectServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import type { Notification } from "@/core/api/schemas";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

@Component({
  selector: "app-inbox-item",
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "message-row" },
  template: `
    <article class="message" [class.message-unread]="isUnread()">
      <h2>{{ item().title }}</h2>
      <p>{{ item().body }}</p>
      <div class="row">
        <time class="quiet" [attr.datetime]="item().createdAt">
          {{ sentAt() }}
        </time>
        @if (isUnread()) {
          <button
            type="button"
            appButton="quiet"
            [attr.aria-label]="'Mark as read: ' + item().title"
            [disabled]="action.isPending()"
            (click)="markAsRead()"
          >
            Mark as read
          </button>
        }
      </div>
    </article>
  `,
})
export class InboxItem {
  readonly item = input.required<Notification>();
  private readonly notices = injectServices().notices;
  protected readonly action = injectAction(endpoints.notifications.read);
  protected readonly isUnread = computed(() => this.item().readAt === null);
  protected readonly sentAt = computed(() =>
    dateFormat.format(new Date(this.item().createdAt)),
  );

  protected markAsRead(): void {
    this.action.mutate(
      { params: { id: this.item().id } },
      {
        onError: (error) => {
          this.notices.danger(describeError(error));
        },
      },
    );
  }
}
