import { VueQueryPlugin } from "@tanstack/vue-query";
import { createApp } from "vue";
import type { RouterHistory } from "vue-router";
import App from "../App.vue";
import { createAppRouter } from "./router";
import { servicesKey, type Services } from "./services";

export function createAdminApp(services: Services, history: RouterHistory) {
  const { router, failure } = createAppRouter(services, history);
  const app = createApp(App, { failure })
    .provide(servicesKey, services)
    .use(VueQueryPlugin, { queryClient: services.queryClient })
    .use(router);
  return { app, router };
}
