import { ChangeDetectionStrategy, Component } from "@angular/core";
import { RouterLink } from "@angular/router";

@Component({
  selector: "app-forbidden-page",
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <h1>You cannot open this page</h1>
    <p>Your role does not include it. Ask an administrator for access.</p>
    <a routerLink="/">Go to your account</a>
  `,
})
export class ForbiddenPage {}
