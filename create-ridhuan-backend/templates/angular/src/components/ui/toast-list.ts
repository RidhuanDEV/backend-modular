import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { injectServices } from "@/app/services";

@Component({
  selector: "app-toast-list",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "toasts", role: "status" },
  template: `
    @for (item of items(); track item.id) {
      <div class="notice" [class.notice-danger]="item.tone === 'danger'">
        <p>{{ item.text }}</p>
        <button
          type="button"
          class="close"
          aria-label="Close message"
          (click)="notices.dismiss(item.id)"
        >
          ×
        </button>
      </div>
    }
  `,
})
export class ToastList {
  protected readonly notices = injectServices().notices;
  protected readonly items = signal(this.notices.list());

  constructor() {
    const stop = this.notices.subscribe(() => {
      this.items.set(this.notices.list());
    });
    inject(DestroyRef).onDestroy(stop);
  }
}
