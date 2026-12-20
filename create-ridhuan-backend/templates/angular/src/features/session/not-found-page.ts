import { ChangeDetectionStrategy, Component } from "@angular/core";
import { RouterLink } from "@angular/router";

@Component({
  selector: "app-not-found-page",
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="centered">
      <div class="stack">
        <h1>Page not found</h1>
        <p>Check the address, or go back to your account.</p>
        <a routerLink="/">Go to your account</a>
      </div>
    </main>
  `,
})
export class NotFoundPage {}
