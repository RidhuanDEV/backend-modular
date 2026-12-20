import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from "@angular/core";
import { injectForm, TanStackField } from "@tanstack/angular-form";
import { Form } from "@/components/ui/form";
import { TextField } from "@/components/ui/text-field";

@Component({
  selector: "app-search-form",
  imports: [Form, TanStackField, TextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: "search" },
  template: `
    <app-form label="Search" [submitForm]="submit">
      <app-text-field
        label="Search by email"
        type="search"
        [tanstackField]="form"
        [defaultValue]="initial()"
        name="search"
        #search="field"
        [field]="search.api"
      />
    </app-form>
  `,
})
export class SearchForm {
  readonly initial = input.required<string>();
  readonly searchChange = output<string>();

  protected readonly form = injectForm({
    defaultValues: { search: "" },
    onSubmit: ({ value }) => {
      this.searchChange.emit(value.search.trim());
    },
  });
  protected readonly submit = () => this.form.handleSubmit();
}
