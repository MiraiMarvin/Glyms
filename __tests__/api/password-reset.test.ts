/**
 * @jest-environment node
 */
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmailTemplate } from "@/lib/brevo";
import { POST as forgotPassword } from "@/app/api/forgot-password/route";
import { POST as resetPassword } from "@/app/api/reset-password/route";

jest.mock("@/lib/brevo", () => ({ sendEmailTemplate: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    passwordResetToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const findUser = prisma.user.findUnique as jest.Mock;
const updateUser = prisma.user.update as jest.Mock;
const createToken = prisma.passwordResetToken.create as jest.Mock;
const findToken = prisma.passwordResetToken.findUnique as jest.Mock;
const invalidateTokens = prisma.passwordResetToken.updateMany as jest.Mock;
const sendEmail = sendEmailTemplate as jest.Mock;

const HOUR = 60 * 60 * 1000;
const user = { id: BigInt(1), email: "user@example.com", firstName: "Ada", lastName: "Test" };

function request(route: string, body: object) {
  return new NextRequest(`http://localhost/api/${route}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function tokenRecord(overrides: object = {}) {
  return {
    id: BigInt(5),
    token: "valid-token",
    email: user.email,
    userId: user.id,
    expiresAt: new Date(Date.now() + HOUR),
    used: false,
    ...overrides,
  };
}

const resetBody = { token: "valid-token", email: user.email, password: "new-password" };

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
  process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
});

describe("POST /api/forgot-password", () => {
  it.each([{}, { email: " " }, { email: "invalid" }])("refuse %j", async (body) => {
    const response = await forgotPassword(request("forgot-password", body));
    expect(response.status).toBe(400);
    expect(createToken).not.toHaveBeenCalled();
  });

  it("répond 500 si l'email ne part pas", async () => {
    findUser.mockResolvedValue(user);
    sendEmail.mockRejectedValue(new Error("Brevo down"));
    const response = await forgotPassword(request("forgot-password", { email: user.email }));
    expect(response.status).toBe(500);
  });

  it("enregistre pour une heure le jeton envoyé par email", async () => {
    findUser.mockResolvedValue(user);
    const response = await forgotPassword(request("forgot-password", { email: "User@Example.com" }));
    expect(response.status).toBe(200);

    const link = new URL(sendEmail.mock.calls[0][0].params.RESET_LINK);
    expect(link.origin + link.pathname).toBe("https://app.example.com/reset-password");
    expect(link.searchParams.get("email")).toBe(user.email);

    const { data } = createToken.mock.calls[0][0];
    expect(data).toMatchObject({
      token: link.searchParams.get("token"),
      email: user.email,
      userId: user.id,
    });
    const lifetime = data.expiresAt.getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(HOUR - 10_000);
    expect(lifetime).toBeLessThanOrEqual(HOUR);
  });

  it("ne révèle pas si le compte existe", async () => {
    findUser.mockResolvedValueOnce(user).mockResolvedValueOnce(null);
    const known = await forgotPassword(request("forgot-password", { email: user.email }));
    const unknown = await forgotPassword(request("forgot-password", { email: "nobody@example.com" }));
    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(await known.json());
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/reset-password", () => {
  it.each([
    { ...resetBody, token: "" },
    { ...resetBody, email: "" },
    { ...resetBody, password: "" },
    { ...resetBody, password: "short" },
    { ...resetBody, email: "invalid" },
  ])("refuse les données %j", async (body) => {
    const response = await resetPassword(request("reset-password", body));
    expect(response.status).toBe(400);
    expect(findToken).not.toHaveBeenCalled();
  });

  it.each([
    ["inconnu", null],
    ["expiré", tokenRecord({ expiresAt: new Date(0) })],
    ["déjà utilisé", tokenRecord({ used: true })],
    ["d'un autre compte", tokenRecord({ email: "other@example.com" })],
  ])("refuse un jeton %s", async (_label, record) => {
    findToken.mockResolvedValue(record);
    findUser.mockResolvedValue(user);
    const response = await resetPassword(request("reset-password", resetBody));
    expect(response.status).toBe(400);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("change le mot de passe et invalide tous les jetons du compte", async () => {
    findToken.mockResolvedValue(tokenRecord());
    findUser.mockResolvedValue(user);
    const response = await resetPassword(request("reset-password", resetBody));
    expect(response.status).toBe(200);

    const { where, data } = updateUser.mock.calls[0][0];
    expect(where).toEqual({ id: user.id });
    expect(await bcrypt.compare(resetBody.password, data.password)).toBe(true);
    expect(invalidateTokens).toHaveBeenCalledWith({
      where: { userId: user.id },
      data: { used: true },
    });
  });
});
