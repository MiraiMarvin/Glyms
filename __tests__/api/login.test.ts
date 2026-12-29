/**
 * @jest-environment node
 */
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { POST as login } from "@/app/api/login/route";

jest.mock("@/lib/brevo", () => ({ sendEmailTemplate: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    loginAttempt: { count: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  },
}));

const findUser = prisma.user.findUnique as jest.Mock;
const countFailures = prisma.loginAttempt.count as jest.Mock;
const recordFailure = prisma.loginAttempt.create as jest.Mock;
const clearFailures = prisma.loginAttempt.deleteMany as jest.Mock;

function request(body: object, ip = "203.0.113.7") {
  return new Request("http://localhost/api/login", {
    method: "POST",
    headers: { "x-real-ip": ip },
    body: JSON.stringify(body),
  });
}

const credentials = { email: "User@Example.com", password: "right-password" };

async function existingUser() {
  findUser.mockResolvedValue({
    id: BigInt(1),
    email: "user@example.com",
    password: await bcrypt.hash("right-password", 4),
    firstName: "Ada",
    lastName: "Test",
    role: "STANDARD",
    companyId: null,
    hasSeenOnboarding: true,
    welcomeEmailSent: true,
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  process.env.JWT_SECRET = "test-secret";
  countFailures.mockResolvedValue(0);
});

describe("POST /api/login", () => {
  it("refuse une requête sans mot de passe", async () => {
    expect((await login(request({ email: "user@example.com" }))).status).toBe(400);
  });

  it("bloque après 5 échecs sur le même email", async () => {
    await existingUser();
    countFailures.mockImplementation(async ({ where }) => (where.email ? 5 : 0));

    const response = await login(request(credentials));
    expect(response.status).toBe(429);
    expect(countFailures).toHaveBeenCalledWith({
      where: { email: "user@example.com", createdAt: { gte: expect.any(Date) } },
    });
  });

  it("bloque après 20 échecs depuis la même adresse IP", async () => {
    await existingUser();
    countFailures.mockImplementation(async ({ where }) => (where.ip === "203.0.113.7" ? 20 : 0));
    expect((await login(request(credentials))).status).toBe(429);
  });

  it.each([
    ["un mauvais mot de passe", true],
    ["un compte inconnu", false],
  ])("enregistre l'échec pour %s", async (_label, userExists) => {
    if (userExists) await existingUser();
    else findUser.mockResolvedValue(null);

    const response = await login(request({ ...credentials, password: "wrong-password" }));
    expect(response.status).toBe(401);
    expect(recordFailure).toHaveBeenCalledWith({
      data: { email: "user@example.com", ip: "203.0.113.7" },
    });
  });

  it("connecte l'utilisateur et efface ses échecs", async () => {
    await existingUser();
    const response = await login(request(credentials));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("token=");
    expect(clearFailures).toHaveBeenCalledWith({ where: { email: "user@example.com" } });
  });
});
