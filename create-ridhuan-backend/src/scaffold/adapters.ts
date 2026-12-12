import type { ProjectAnswers, ScaffoldResult, TemplateId } from "../types.js";
import { scaffoldExpress } from "./express.js";
import { scaffoldNestjs } from "./nestjs.js";
import { scaffoldGolang } from "./golang.js";
import { scaffoldDotnet } from "./dotnet.js";
import { scaffoldSpringboot } from "./springboot.js";
import { scaffoldLaravel } from "./laravel.js";
import { scaffoldFastapi } from "./fastapi.js";

type ScaffoldAdapter = (source: string, answers: ProjectAnswers) => Promise<ScaffoldResult>;

export const scaffoldAdapters = {
  "express-typescript": scaffoldExpress,
  nestjs: scaffoldNestjs,
  golang: scaffoldGolang,
  dotnet: scaffoldDotnet,
  fastapi: scaffoldFastapi,
  springboot: scaffoldSpringboot,
  laravel: scaffoldLaravel,
} satisfies Record<TemplateId, ScaffoldAdapter>;
