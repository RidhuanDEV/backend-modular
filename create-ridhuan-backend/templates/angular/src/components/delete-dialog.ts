import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from "@angular/core";
import { injectServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { StatusMessage } from "@/components/ui/feedback";
import { settled } from "@/components/ui/form";
import { describeError } from "@/core/api/errors";

@Component({
  selector: "app-delete-dialog",
  imports: [Button, Dialog, StatusMessage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [heading]="heading()" (dismiss)="closed.emit()">
      <p><ng-content /></p>
      @if (failure(); as error) {
        <app-status-message tone="danger">
          {{ describeError(error) }}
        </app-status-message>
      }
      <div class="actions">
        <button type="button" appButton="quiet" (click)="closed.emit()">
          Cancel
        </button>
        <button
          type="button"
          appButton="danger"
          [disabled]="busy()"
          (click)="confirm()"
        >
          {{ heading() }}
        </button>
      </div>
    </app-dialog>
  `,
})
export class DeleteDialog {
  readonly heading = input.required<string>();
  readonly name = input.required<string>();
  readonly busy = input.required<boolean>();
  readonly failure = input.required<Error | null>();
  readonly remove = input.required<() => Promise<unknown>>();
  readonly closed = output();
  protected readonly describeError = describeError;
  private readonly notices = injectServices().notices;

  protected confirm(): Promise<void> {
    return settled(this.removeAndClose());
  }

  private async removeAndClose(): Promise<void> {
    await this.remove()();
    this.notices.success(`Deleted ${this.name()}.`);
    this.closed.emit();
  }
}
