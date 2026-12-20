import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from "@angular/core";
import { revalidateLogic } from "@tanstack/angular-form";
import { describeError } from "@/core/api/errors";
import { Button } from "./button";
import { StatusMessage } from "./feedback";

/** Validates on submit, then again on every change until the form is valid. */
export const validation = revalidateLogic();

/** Keeps the form busy until a write ends. The mutation itself holds the error. */
export async function settled(write: Promise<unknown>): Promise<void> {
  await Promise.allSettled([write]);
}

/** The form element, its failure message and its buttons. */
@Component({
  selector: "app-form",
  imports: [Button, StatusMessage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="stack" novalidate (submit)="$event.preventDefault(); send()">
      <ng-content />
      @if (failure(); as error) {
        <app-status-message tone="danger">
          {{ describeError(error) }}
        </app-status-message>
      }
      <div class="actions">
        @if (cancellable()) {
          <button type="button" appButton="quiet" (click)="dismiss.emit()">
            Cancel
          </button>
        }
        <button type="submit" appButton [disabled]="busy()">
          {{ label() }}
        </button>
      </div>
    </form>
  `,
})
export class Form {
  readonly label = input.required<string>();
  readonly submitForm = input.required<() => Promise<void>>();
  readonly busy = input(false);
  readonly failure = input<Error | null>(null);
  readonly cancellable = input(false);
  readonly dismiss = output();
  protected readonly describeError = describeError;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected async send(): Promise<void> {
    await this.submitForm()();
    // The invalid fields are marked in the next frame.
    requestAnimationFrame(() => {
      const { nativeElement } = this.host;
      nativeElement.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    });
  }
}
