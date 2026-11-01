import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "./../src/app.module.js";

type App = Parameters<typeof request>[0];

const TEST_JWT_SECRET =
  "atlas-v2-e2e-jwt-secret-value-not-for-production-use";

function ensureTestJwtSecret(): void {
  const current = process.env.JWT_SECRET?.trim();
  if (!current || current.length < 32) {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  }
}

describe("AppController (e2e)", () => {
  let app: INestApplication<App> | undefined;

  beforeEach(async () => {
    ensureTestJwtSecret();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it("/ (GET)", () => {
    return request(app!.getHttpServer())
      .get("/")
      .expect(200)
      .expect({
        application: "Atlas Factory OS",
        version: "0.1",
        status: "Running",
      });
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });
});
