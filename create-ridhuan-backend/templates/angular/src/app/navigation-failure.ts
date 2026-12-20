import { inject, Injectable, signal } from "@angular/core";
import { Router, type NavigationError } from "@angular/router";

/** Holds the reason when a page could not open, for example without a server. */
@Injectable({ providedIn: "root" })
export class NavigationFailure {
  private readonly router = inject(Router);
  private readonly event = signal<NavigationError | null>(null);

  readonly current = this.event.asReadonly();

  report(event: NavigationError): void {
    this.event.set(event);
  }

  retry(url: string): void {
    this.event.set(null);
    void this.router.navigateByUrl(url, { onSameUrlNavigation: "reload" });
  }
}
