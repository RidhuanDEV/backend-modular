import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  input,
  output,
  viewChild,
} from "@angular/core";

/**
 * Render it to open it and remove it to close it. The browser traps focus,
 * handles Escape and returns focus to the opener.
 */
@Component({
  selector: "app-dialog",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      class="dialog"
      aria-labelledby="dialog-title"
      (cancel)="$event.preventDefault(); dismiss.emit()"
    >
      <div class="stack">
        <h2 id="dialog-title">{{ heading() }}</h2>
        <ng-content />
      </div>
    </dialog>
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly dismiss = output();
  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>("dialog");

  constructor() {
    afterNextRender(() => {
      const { nativeElement } = this.dialog();
      nativeElement.showModal();
    });
    inject(DestroyRef).onDestroy(() => {
      const { nativeElement } = this.dialog();
      nativeElement.close();
    });
  }
}
