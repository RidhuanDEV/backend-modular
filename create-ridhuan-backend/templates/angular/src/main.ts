import { bootstrapApplication } from "@angular/platform-browser";
import { App } from "./app/app";
import { provideApp } from "./app/config";
import { createServices } from "./app/services";

void bootstrapApplication(App, { providers: provideApp(createServices()) });
