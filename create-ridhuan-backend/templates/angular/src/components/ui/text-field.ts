import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { FieldControl } from "./field";

@Component({
  selector: "app-text-field",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "field" },
  template: `
    <label [for]="id">{{ label() }}</label>
    <input
      #control
      class="input"
      [id]="id"
      [name]="field().name"
      [type]="type()"
      [autocomplete]="autocomplete()"
      [value]="field().state.value"
      [attr.aria-invalid]="error !== undefined"
      [attr.aria-describedby]="(error ?? hint()) ? id + '-note' : null"
      (input)="field().handleChange(control.value)"
      (blur)="field().handleBlur()"
    />
    @if (error ?? hint(); as note) {
      <p [id]="id + '-note'" [class]="error ? 'field-error' : 'field-hint'">
        {{ note }}
      </p>
    }
  `,
})
export class TextField extends FieldControl<string> {
  readonly type = input<"text" | "email" | "password" | "search">("text");
  readonly autocomplete = input<AutoFill>("off");
  readonly hint = input<string>();
}
