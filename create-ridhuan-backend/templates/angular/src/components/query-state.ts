import {
  ChangeDetectionStrategy,
  Component,
  input,
  type Signal,
} from "@angular/core";
import { FailureState, LoadingState } from "@/components/ui/feedback";
import { describeError } from "@/core/api/errors";

interface QueryLike {
  readonly error: Signal<Error | null>;
  refetch(): Promise<unknown>;
}

/** What to show while a query has no data: its progress or its error. */
@Component({
  selector: "app-query-state",
  imports: [FailureState, LoadingState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (query().error(); as error) {
      <app-failure-state
        [message]="describeError(error)"
        (retry)="query().refetch()"
      />
    } @else {
      <app-loading-state [label]="loading()" />
    }
  `,
})
export class QueryState {
  readonly query = input.required<QueryLike>();
  readonly loading = input.required<string>();
  protected readonly describeError = describeError;
}
