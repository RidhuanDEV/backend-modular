import { createWebHistory } from "vue-router";
import { createAdminApp } from "./app/create";
import { createServices } from "./app/services";
import "./styles/app.css";

const { app } = createAdminApp(createServices(), createWebHistory());
app.mount("#app");
