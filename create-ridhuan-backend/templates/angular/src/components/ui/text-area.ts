import { ChangeDetectionStrategy, Component } from "@angular/core";
import { FieldControl } from "./field";

@Component({
  selector: "app-text-area",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "field" },
  template: `
    <label [for]="id">{{ label() }}</label>
    <textarea
      #control
      class="input"
      [id]="id"
      [name]="field().name"
      [value]="field().state.value"
      [attr.aria-invalid]="error !== undefined"
      [attr.aria-describedby]="error ? id + '-note' : null"
      (input)="field().handleChange(control.value)"
      (blur)="field().handleBlur()"
    ></textarea>
    @if (error; as note) {
      <p class="field-error" [id]="id + '-note'">{{ note }}</p>
    }
  `,
})
export class TextArea extends FieldControl<string> {}
