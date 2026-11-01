import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthUserResponse } from "./auth.types.js";

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUserResponse => {
    const request = context.switchToHttp().getRequest<{
      user: AuthUserResponse;
    }>();
    return request.user;
  },
);
