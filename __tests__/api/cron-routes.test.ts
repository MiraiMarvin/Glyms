/**
 * @jest-environment node
 */
import path from "node:path";
import { NextRequest } from "next/server";
import vercelConfig from "@/vercel.json";

jest.mock("@/lib/brevo", () => ({ sendEmailTemplate: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    event: { findMany: jest.fn(async () => []) },
    notification: { findFirst: jest.fn(), create: jest.fn() },
    feedback: { findUnique: jest.fn() },
  },
}));

const cronPaths = vercelConfig.crons.map((cron) => cron.path);

function cronRequest(route: string, authorization?: string) {
  return new NextRequest(`http://localhost${route}`, {
    headers: authorization ? { authorization } : {},
  });
}

const loadRoute = (route: string) => import(path.join(process.cwd(), "app", route, "route.ts"));

beforeEach(() => {
  process.env.CRON_SECRET = "cron-secret";
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("Vercel crons", () => {
  it("planifie les quatre tâches automatiques", () => {
    expect(cronPaths.sort()).toEqual([
      "/api/events/check-ended",
      "/api/events/questionnaire-reminders",
      "/api/feedback/create-requests",
      "/api/notifications/send-reminders",
    ]);
  });

  it.each(cronPaths)("%s refuse un GET sans le secret", async (route) => {
    const { GET } = await loadRoute(route);
    expect((await GET(cronRequest(route))).status).toBe(401);
    expect((await GET(cronRequest(route, "Bearer wrong"))).status).toBe(401);
  });

  it.each(cronPaths)("%s exécute la tâche sur le GET de Vercel", async (route) => {
    const { GET } = await loadRoute(route);
    expect((await GET(cronRequest(route, "Bearer cron-secret"))).status).toBe(200);
  });
});
