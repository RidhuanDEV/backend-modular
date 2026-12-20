import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { FieldControl, type Option } from "./field";

@Component({
  selector: "app-select-field",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "field" },
  template: `
    <label [for]="id">{{ label() }}</label>
    <select
      #control
      class="input"
      [id]="id"
      [name]="field().name"
      [attr.aria-invalid]="error !== undefined"
      [attr.aria-describedby]="error ? id + '-note' : null"
      (change)="field().handleChange(control.value)"
      (blur)="field().handleBlur()"
    >
      <option value="" [selected]="field().state.value === ''">
        {{ placeholder() }}
      </option>
      @for (option of options(); track option.id) {
        <option
          [value]="option.id"
          [selected]="field().state.value === option.id"
        >
          {{ option.name }}
        </option>
      }
    </select>
    @if (error; as note) {
      <p class="field-error" [id]="id + '-note'">{{ note }}</p>
    }
  `,
})
export class SelectField extends FieldControl<string> {
  readonly placeholder = input.required<string>();
  readonly options = input.required<readonly Option[]>();
}
