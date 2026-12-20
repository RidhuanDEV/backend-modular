import { computed, Directive, input } from "@angular/core";

const styles = {
  primary: "button",
  quiet: "button button-quiet",
  danger: "button button-danger",
  icon: "button button-icon",
} as const;

/** Styles a real button: `<button type="button" appButton="quiet">`. */
@Directive({
  selector: "button[appButton]",
  host: { "[class]": "classes()" },
})
export class Button {
  readonly appButton = input<keyof typeof styles | "">("");
  protected readonly classes = computed(
    () => styles[this.appButton() || "primary"],
  );
}
