import {
  inject,
  provideBrowserGlobalErrorListeners,
  provideEnvironmentInitializer,
  type EnvironmentProviders,
  type Provider,
} from "@angular/core";
import {
  provideRouter,
  Router,
  withNavigationErrorHandler,
} from "@angular/router";
import { provideTanStackQuery } from "@tanstack/angular-query";
import { NavigationFailure } from "./navigation-failure";
import { routes } from "./routes";
import { SERVICES, type Services } from "./services";

export function provideApp(
  services: Services,
): (Provider | EnvironmentProviders)[] {
  return [
    provideBrowserGlobalErrorListeners(),
    { provide: SERVICES, useValue: services },
    provideTanStackQuery(() => services.queryClient),
    provideRouter(
      routes,
      withNavigationErrorHandler((event) => {
        inject(NavigationFailure).report(event);
      }),
    ),
    provideEnvironmentInitializer(() => {
      const router = inject(Router);
      services.session.onEnd(() => {
        const path = router.url.split("?")[0] ?? "";
        if (path !== "/login" && path !== "/register") {
          const queryParams = { redirect: router.url };
          void router.navigate(["/login"], { queryParams });
        }
      });
    }),
  ];
}
