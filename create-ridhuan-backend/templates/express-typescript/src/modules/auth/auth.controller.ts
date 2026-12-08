import type { Request, Response, NextFunction } from "express";
import { validatedInput } from "../../core/middleware/validate.middleware.js";
import { AuthService } from "./auth.service.js";
import { requireAuthenticatedUser } from "../../core/http/request-context.js";
import {
  sendSuccess,
  sendCreated,
  sendNoContent,
} from "../../utils/response.js";
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  logoutSchema,
} from "./auth.schema.js";
import {
  clearRefreshCookie,
  issueTokens,
  refreshTokenFrom,
} from "../../core/http/refresh-cookie.js";

const service = new AuthService();

export class AuthController {
  register = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = await service.register(
        validatedInput(req, "body", registerSchema),
        req.requestId,
      );
      sendCreated(res, user);
    } catch (err) {
      next(err);
    }
  };

  login = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await service.login(
        validatedInput(req, "body", loginSchema),
        req.requestId,
      );
      sendSuccess(res, { data: issueTokens(res, result) });
    } catch (err) {
      next(err);
    }
  };

  refresh = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = validatedInput(req, "body", refreshSchema);
      const result = await service.refresh(
        refreshTokenFrom(req, body.refreshToken),
        req.requestId,
      );
      sendSuccess(res, { data: issueTokens(res, result) });
    } catch (err) {
      next(err);
    }
  };

  logout = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = validatedInput(req, "body", logoutSchema);
      await service.logout(
        refreshTokenFrom(req, body.refreshToken),
        req.requestId,
      );
      clearRefreshCookie(res);
      sendNoContent(res);
    } catch (err) {
      next(err);
    }
  };

  me = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const authUser = requireAuthenticatedUser(req);
      const user = await service.me(authUser.id);
      sendSuccess(res, { data: user });
    } catch (err) {
      next(err);
    }
  };
}
