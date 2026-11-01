import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import * as argon2 from "argon2";
import cookieParser from "cookie-parser";
import request from "supertest";
import { UserRole } from "../src/generated/prisma/client.js";
import { AppModule } from "../src/app.module.js";
import { AUTH_COOKIE_NAME } from "../src/auth/auth-cookie.js";
import { assertE2eDatabaseUrl } from "./e2e-database.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

type App = Parameters<typeof request>[0];

const TEST_JWT_SECRET =
  "atlas-v2-e2e-jwt-secret-value-not-for-production-use";

function ensureTestJwtSecret(): void {
  const current = process.env.JWT_SECRET?.trim();
  if (!current || current.length < 32) {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  }
}

function cookieHeader(response: request.Response): string[] {
  const raw = response.headers["set-cookie"];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

describe("Auth (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const activeEmail = `auth-e2e-active-${suffix}@atlas.test`;
  const inactiveEmail = `auth-e2e-inactive-${suffix}@atlas.test`;
  const password = "e2e-password-not-a-secret-for-prod";

  beforeAll(async () => {
    assertE2eDatabaseUrl();
    ensureTestJwtSecret();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    const [{ current_database: currentDatabase }] = await prisma.$queryRaw<
      Array<{ current_database: string }>
    >`SELECT current_database()`;
    if (currentDatabase !== "atlas_e2e") {
      throw new Error(
        "E2E tests connected to a database other than atlas_e2e. Aborting.",
      );
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    await prisma.user.createMany({
      data: [
        {
          email: activeEmail,
          passwordHash,
          name: "E2E Active",
          role: UserRole.OPERATOR,
          isActive: true,
        },
        {
          email: inactiveEmail,
          passwordHash,
          name: "E2E Inactive",
          role: UserRole.OPERATOR,
          isActive: false,
        },
      ],
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { in: [activeEmail, inactiveEmail] } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it("rejects a wrong password with 401 and no auth cookie", async () => {
    const response = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: activeEmail, password: "wrong-password" })
      .expect(401);

    expect(response.body).not.toHaveProperty("passwordHash");
    const cookies = cookieHeader(response).join(";");
    expect(cookies).not.toContain(`${AUTH_COOKIE_NAME}=`);
  });

  it("rejects an inactive user with 401", async () => {
    await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: inactiveEmail, password })
      .expect(401);
  });

  it("sets an HttpOnly cookie on login and returns the public user", async () => {
    const response = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: activeEmail, password })
      .expect(200);

    expect(response.body.email).toBe(activeEmail);
    expect(response.body.role).toBe(UserRole.OPERATOR);
    expect(response.body).not.toHaveProperty("passwordHash");
    expect(response.body).not.toHaveProperty("token");

    const cookies = cookieHeader(response);
    expect(cookies.some((item) => item.startsWith(`${AUTH_COOKIE_NAME}=`))).toBe(
      true,
    );
    expect(cookies.some((item) => /httponly/i.test(item))).toBe(true);
  });

  it("returns the current user from GET /auth/me with the cookie", async () => {
    const login = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: activeEmail, password })
      .expect(200);

    const me = await request(app.getHttpServer())
      .get("/auth/me")
      .set("Cookie", cookieHeader(login))
      .expect(200);

    expect(me.body.email).toBe(activeEmail);
    expect(me.body.isActive).toBe(true);
    expect(me.body).not.toHaveProperty("passwordHash");
  });

  it("rejects GET /auth/me without a cookie", async () => {
    await request(app.getHttpServer()).get("/auth/me").expect(401);
  });

  it("clears the cookie on logout so /auth/me fails afterwards", async () => {
    const login = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: activeEmail, password })
      .expect(200);

    const logout = await request(app.getHttpServer())
      .post("/auth/logout")
      .set("Cookie", cookieHeader(login))
      .expect(200);

    const cleared = cookieHeader(logout).join(";");
    expect(cleared.toLowerCase()).toMatch(/max-age=0|expires=/i);

    await request(app.getHttpServer())
      .get("/auth/me")
      .set("Cookie", cookieHeader(logout))
      .expect(401);
  });

  it("does not register a public signup route", async () => {
    await request(app.getHttpServer())
      .post("/auth/register")
      .send({ email: activeEmail, password })
      .expect(404);
  });

  it("keeps business APIs public without a session", async () => {
    await request(app.getHttpServer()).get("/raw-materials").expect(200);
  });
});
