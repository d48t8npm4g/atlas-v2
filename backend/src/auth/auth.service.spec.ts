import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { UserRole } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { AuthService } from "./auth.service.js";

jest.mock("@nestjs/jwt", () => ({
  JwtService: class JwtService {},
}));

jest.mock("argon2", () => ({
  argon2id: 2,
  verify: jest.fn(),
}));

describe("AuthService", () => {
  const prisma = {
    user: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };
  const jwtService = {
    signAsync: jest.fn(),
  };

  let service: AuthService;
  const activeUser = {
    id: "user-1",
    email: "operator@example.com",
    passwordHash: "stored-hash",
    name: "Op",
    role: UserRole.OPERATOR,
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
    );
  });

  it("returns a token and public user on valid credentials", async () => {
    prisma.user.findFirst.mockResolvedValue(activeUser);
    (argon2.verify as jest.Mock).mockResolvedValue(true);
    prisma.user.update.mockResolvedValue(activeUser);
    jwtService.signAsync.mockResolvedValue("signed-jwt");

    const result = await service.login({
      email: "operator@example.com",
      password: "correct-password",
    });

    expect(result.token).toBe("signed-jwt");
    expect(result.user).toEqual({
      id: "user-1",
      email: "operator@example.com",
      name: "Op",
      role: UserRole.OPERATOR,
      isActive: true,
    });
    expect(result.user).not.toHaveProperty("passwordHash");
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: "user-1",
      role: UserRole.OPERATOR,
    });
  });

  it("rejects a missing user with a generic 401", async () => {
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.login({ email: "missing@example.com", password: "x" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.verify).not.toHaveBeenCalled();
  });

  it("rejects an inactive user with a generic 401", async () => {
    prisma.user.findFirst.mockResolvedValue({
      ...activeUser,
      isActive: false,
    });

    await expect(
      service.login({
        email: "operator@example.com",
        password: "correct-password",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(argon2.verify).not.toHaveBeenCalled();
  });

  it("rejects a wrong password with a generic 401", async () => {
    prisma.user.findFirst.mockResolvedValue(activeUser);
    (argon2.verify as jest.Mock).mockResolvedValue(false);

    await expect(
      service.login({
        email: "operator@example.com",
        password: "wrong-password",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });
});
