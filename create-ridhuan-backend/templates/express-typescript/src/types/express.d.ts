// @feature:auth:start
import type { JwtUserPayload } from "./index.js";
// @feature:auth:end

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      // @feature:auth:start
      user?: JwtUserPayload;
      // @feature:auth:end
    }
  }
}

export {};
