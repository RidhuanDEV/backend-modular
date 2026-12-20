import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { FieldControl, type Option } from "./field";

@Component({
  selector: "app-choice-list",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset
      class="choices"
      [attr.aria-describedby]="error ? id + '-note' : null"
    >
      <legend>{{ label() }}</legend>
      @for (option of options(); track option.id) {
        <label class="choice">
          <input
            type="checkbox"
            [checked]="field().state.value.includes(option.id)"
            (change)="toggle(option.id)"
          />
          {{ option.name }}
        </label>
      }
      @if (error; as note) {
        <p class="field-error" [id]="id + '-note'">{{ note }}</p>
      }
    </fieldset>
  `,
})
export class ChoiceList extends FieldControl<string[]> {
  readonly options = input.required<readonly Option[]>();

  protected toggle(id: string): void {
    const selected = this.field().state.value;
    const others = selected.filter((item) => item !== id);
    const isSelected = others.length < selected.length;
    this.field().handleChange(isSelected ? others : [...others, id]);
  }
}
