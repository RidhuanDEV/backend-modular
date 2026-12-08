import type { Request, Response, NextFunction } from "express";
import { validatedInput } from "../../core/middleware/validate.middleware.js";
import { UserService } from "./user.service.js";
import {
  requireAuthenticatedUser,
  requireRouteParam,
} from "../../core/http/request-context.js";
import {
  sendSuccess,
  sendCreated,
  sendNoContent,
} from "../../utils/response.js";
import type { SearchUserDto } from "./dto/search-user.dto.js";
import type { CreateUserDto } from "./dto/create-user.dto.js";
import type { UpdateUserDto } from "./dto/update-user.dto.js";
import {
  createUserSchema,
  searchUserSchema,
  updateUserSchema,
} from "./user.schema.js";

const service = new UserService();

export class UserController {
  getAll = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const query: SearchUserDto = validatedInput(
        req,
        "query",
        searchUserSchema,
      );
      const result = await service.findAll(query);
      sendSuccess(res, {
        data: result.data,
        meta: result.meta,
      });
    } catch (error) {
      next(error);
    }
  };

  getById = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const id = requireRouteParam(req, "id");
      const result = await service.findById(id);
      sendSuccess(res, { data: result });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = requireAuthenticatedUser(req);
      const reqIdStr = req.requestId;

      const data: CreateUserDto = validatedInput(req, "body", createUserSchema);
      const result = await service.create(data, user, reqIdStr);
      sendCreated(res, result);
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const id = requireRouteParam(req, "id");
      const user = requireAuthenticatedUser(req);
      const reqIdStr = req.requestId;

      const data: UpdateUserDto = validatedInput(req, "body", updateUserSchema);
      const result = await service.update(id, data, user, reqIdStr);
      sendSuccess(res, { data: result });
    } catch (error) {
      next(error);
    }
  };

  delete = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const id = requireRouteParam(req, "id");
      const user = requireAuthenticatedUser(req);
      const reqIdStr = req.requestId;

      await service.delete(id, user, reqIdStr);
      sendNoContent(res);
    } catch (error) {
      next(error);
    }
  };
}
