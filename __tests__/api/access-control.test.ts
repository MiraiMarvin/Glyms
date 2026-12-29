/**
 * @jest-environment node
 */
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/server-auth";
import { assertEventAccess } from "@/lib/event-access";
import { isCompanyAdmin } from "@/lib/company-access";
import { isCronRequest } from "@/lib/cron-auth";
import { validateOfficeCredentials } from "@/lib/officeApiAuth";
import { DELETE, PUT } from "@/app/api/users/[id]/route";
import { POST as answerInvitation } from "@/app/api/events/[id]/invitation/route";
import { POST as addParticipant } from "@/app/api/events/[id]/users/route";

jest.mock("jose", () => ({
  SignJWT: jest.fn(),
  jwtVerify: async (token: string, secret: Uint8Array) => ({
    payload: jest.requireActual("jsonwebtoken").verify(token, Buffer.from(secret)),
  }),
}));
jest.mock("@/lib/supabaseServer", () => ({ supabaseServer: {} }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    event: { findUnique: jest.fn(), update: jest.fn() },
    notification: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const findUser = prisma.user.findUnique as jest.Mock;
const findEvent = prisma.event.findUnique as jest.Mock;

function request(userId: string, body: object = {}, secret = "test-secret") {
  const token = jwt.sign({ id: userId, email: "user@example.com" }, secret);
  return new NextRequest("http://localhost/api/events/10/users", {
    method: "POST",
    headers: { cookie: `token=${token}` },
    body: JSON.stringify(body),
  });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  process.env.JWT_SECRET = "test-secret";
});

describe("requireAuthUser", () => {
  it("refuse un jeton signé avec un autre secret", async () => {
    expect(await requireAuthUser(request("1", {}, "supersecretkey"))).toMatchObject({ status: 401 });
  });

  it("refuse toute session si JWT_SECRET est absent", async () => {
    const req = request("1");
    delete process.env.JWT_SECRET;
    expect(await requireAuthUser(req)).toMatchObject({ status: 401 });
  });

  it("refuse un userId différent de la session", async () => {
    expect(await requireAuthUser(request("1"), "2")).toMatchObject({ status: 403 });
  });

  it("accepte la session correspondante", async () => {
    expect(await requireAuthUser(request("1"), "1")).toMatchObject({ ok: true, userId: BigInt(1) });
  });
});

describe("/api/users/[id]", () => {
  it("interdit de modifier un autre compte", async () => {
    const response = await PUT(request("1", { password: "new-password" }), params("2"));
    expect(response.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it.each([undefined, "wrong"])("refuse la suppression avec le mot de passe %s", async (password) => {
    findUser.mockResolvedValue({ id: BigInt(1), password: await bcrypt.hash("right", 4) });
    const response = await DELETE(request("1", { password }), params("1"));
    expect(response.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("supprime le compte avec le bon mot de passe", async () => {
    findUser.mockResolvedValue({ id: BigInt(1), password: await bcrypt.hash("right", 4) });
    const response = await DELETE(request("1", { password: "right" }), params("1"));
    expect(response.status).toBe(200);
  });
});

describe("événements", () => {
  const event = {
    createdById: BigInt(9),
    isPublic: false,
    users: [],
    notifications: [],
    User_Event_createdByIdToUser: { companyId: BigInt(5) },
  };

  it("refuse l'acceptation sans invitation", async () => {
    findEvent.mockResolvedValue(event);
    const response = await answerInvitation(request("1", { userId: "1", action: "accept" }), params("10"));
    expect(response.status).toBe(403);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it("refuse l'ajout d'un participant par un administrateur d'une autre entreprise", async () => {
    findEvent.mockResolvedValue(event);
    findUser.mockResolvedValue({ role: "ADMIN", companyId: BigInt(6) });
    const response = await addParticipant(request("1", { userId: "2" }));
    expect(response.status).toBe(403);
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it.each([
    ["absent", null, { ok: false, status: 404 }],
    ["privé sans lien", event, { ok: false, status: 403 }],
    ["avec participation", { ...event, users: [{ id: BigInt(1) }] }, { ok: true }],
    ["avec invitation", { ...event, notifications: [{ id: BigInt(1) }] }, { ok: true }],
    ["public dans une autre entreprise", { ...event, isPublic: true }, { ok: false, status: 403 }],
  ])("contrôle l'accès à un événement %s", async (_label, value, expected) => {
    findEvent.mockResolvedValue(value);
    findUser.mockResolvedValue({ companyId: BigInt(6) });
    expect(await assertEventAccess(BigInt(10), "1")).toEqual(expected);
  });

  it("ouvre un événement public aux collègues", async () => {
    findEvent.mockResolvedValue({ ...event, isPublic: true });
    findUser.mockResolvedValue({ companyId: BigInt(5) });
    expect(await assertEventAccess(BigInt(10), "1")).toEqual({ ok: true });
  });
});

describe("rôles et secrets", () => {
  it("limite l'administrateur à son entreprise", async () => {
    findUser.mockResolvedValue({ role: "ADMIN", companyId: BigInt(5) });
    expect(await isCompanyAdmin("1", BigInt(5))).toBe(true);
    expect(await isCompanyAdmin("1", BigInt(6))).toBe(false);
    findUser.mockResolvedValue({ role: "STANDARD", companyId: BigInt(5) });
    expect(await isCompanyAdmin("1", BigInt(5))).toBe(false);
  });

  it("refuse un cron quand CRON_SECRET est absent", () => {
    delete process.env.CRON_SECRET;
    const headers = { authorization: "Bearer undefined" };
    expect(isCronRequest(new Request("http://localhost", { headers }))).toBe(false);
    process.env.CRON_SECRET = "cron";
    expect(isCronRequest(new Request("http://localhost", { headers: { authorization: "Bearer cron" } }))).toBe(true);
  });

  it("refuse le back-office non configuré ou en admin/admin", () => {
    delete process.env.OFFICE_USERNAME;
    delete process.env.OFFICE_PASSWORD;
    expect(validateOfficeCredentials("admin", "admin")).toBe(false);
    process.env.OFFICE_USERNAME = "office";
    process.env.OFFICE_PASSWORD = "long-password";
    expect(validateOfficeCredentials("admin", "admin")).toBe(false);
    expect(validateOfficeCredentials("office", "long-password")).toBe(true);
  });
});
