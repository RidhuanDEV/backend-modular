import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { FailureState } from "@/components/ui/feedback";
import { ToastList } from "@/components/ui/toast-list";
import { describeError } from "@/core/api/errors";
import { NavigationFailure } from "./navigation-failure";

@Component({
  selector: "app-root",
  imports: [FailureState, RouterOutlet, ToastList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (failure.current(); as event) {
      <app-failure-state
        [message]="describeError(event.error)"
        (retry)="failure.retry(event.url)"
      />
    }
    <router-outlet />
    <app-toast-list />
  `,
})
export class App {
  protected readonly failure = inject(NavigationFailure);
  protected readonly describeError = describeError;
}
