import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from "@angular/core";
import type { PageMeta } from "@/core/api/schemas";
import { Button } from "./button";

@Component({
  selector: "app-page-buttons",
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="row" aria-label="Pages">
      <button
        type="button"
        appButton="quiet"
        [disabled]="!page().hasPrevPage"
        (click)="pageChange.emit(page().page - 1)"
      >
        Previous
      </button>
      <p>Page {{ page().page }} of {{ last() }}</p>
      <button
        type="button"
        appButton="quiet"
        [disabled]="!page().hasNextPage"
        (click)="pageChange.emit(page().page + 1)"
      >
        Next
      </button>
    </nav>
  `,
})
export class PageButtons {
  readonly page = input.required<PageMeta>();
  readonly pageChange = output<number>();
  protected readonly last = computed(() => Math.max(this.page().totalPages, 1));
}
