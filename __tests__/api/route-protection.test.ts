/**
 * @jest-environment node
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

jest.mock("jose", () => ({ jwtVerify: jest.fn(), SignJWT: jest.fn() }));
jest.mock("@/lib/supabaseServer", () => ({ supabaseServer: {} }));
jest.mock("@/lib/brevo", () => ({ sendEmailTemplate: jest.fn() }));
jest.mock("@/lib/prisma", () => {
  const model = {
    findUnique: jest.fn(async () => ({ id: BigInt(1), createdById: BigInt(99), users: [] })),
  };
  const prisma = new Proxy({}, { get: () => model });
  return { __esModule: true, prisma, default: prisma };
});

const API_DIR = path.join(process.cwd(), "app/api");
const PUBLIC_ROUTES = [
  "cpu",
  "forgot-password",
  "login",
  "logout",
  "office/login",
  "office/logout",
  "register-team/prepare",
  "reset-password",
  "stripe/create-checkout-session",
  "stripe/pricing",
  "stripe/verify-session",
  "stripe/webhook",
];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const BODY = {
  userId: "1",
  createdById: "1",
  companyId: "1",
  eventId: "1",
  badgeId: "1",
  proposalId: "1",
  placeId: "1",
  userIds: ["1"],
  dates: ["2026-01-01"],
  name: "name",
  message: "message",
  action: "accept",
  state: "pending",
  participated: true,
};

const routes = readdirSync(API_DIR, { recursive: true, encoding: "utf8" })
  .filter((file) => path.basename(file) === "route.ts")
  .map((file) => path.dirname(file))
  .filter((route) => !PUBLIC_ROUTES.includes(route));

function buildRequest(route: string, method: string) {
  const url = `http://localhost/api/${route.replace(/\[\w+\]/g, "1")}?userId=1&companyId=1&eventId=1`;
  if (method === "GET") return new NextRequest(url);
  if (route === "upload" || route === "events/[id]/photos") {
    const form = new FormData();
    form.set("userId", "1");
    form.set("file", new File(["x"], "x.png", { type: "image/png" }));
    return new NextRequest(url, { method, body: form });
  }
  return new NextRequest(url, { method, body: JSON.stringify(BODY) });
}

describe("API routes without a session", () => {
  beforeAll(() => {
    delete process.env.CRON_SECRET;
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each(routes)("%s répond 401", async (route) => {
    const handlers = await import(path.join(API_DIR, route, "route.ts"));
    const methods = METHODS.filter((method) => handlers[method]);
    expect(methods.length).toBeGreaterThan(0);

    for (const method of methods) {
      const response = await handlers[method](buildRequest(route, method), {
        params: Promise.resolve({ id: "1", photoId: "1" }),
      });
      expect(`${method} ${response.status}`).toBe(`${method} 401`);
    }
  });
});
