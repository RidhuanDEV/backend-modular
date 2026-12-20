import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from "@angular/core";
import { Button } from "./button";

@Component({
  selector: "app-status-message",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="notice notice-plain"
      [class.notice-danger]="tone() === 'danger'"
      [attr.role]="tone() === 'danger' ? 'alert' : 'status'"
    >
      <p><ng-content /></p>
    </div>
  `,
})
export class StatusMessage {
  readonly tone = input.required<"success" | "danger">();
}

@Component({
  selector: "app-loading-state",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="state" role="status">
      <p class="quiet">{{ label() }}</p>
    </div>
  `,
})
export class LoadingState {
  readonly label = input.required<string>();
}

@Component({
  selector: "app-failure-state",
  imports: [Button],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="state" role="alert">
      <p>{{ message() }}</p>
      <button type="button" appButton="quiet" (click)="retry.emit()">
        Try again
      </button>
    </div>
  `,
})
export class FailureState {
  readonly message = input.required<string>();
  readonly retry = output();
}
