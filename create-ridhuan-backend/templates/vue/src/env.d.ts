/// <reference types="vite/client" />

// vue-tsc reads the real component types. ESLint only needs to know the shape.
declare module "*.vue" {
  import type { DefineComponent } from "vue";

  const component: DefineComponent;
  export default component;
}
