/**
 * @jest-environment node
 */
import type Stripe from "stripe";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { createTeamFromPayload } from "@/lib/register-team.server";
import { retrieveCheckoutSession } from "@/lib/stripe";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { POST as verifySession } from "@/app/api/stripe/verify-session/route";

const constructEvent = jest.fn();
let signature: string | null = "sig";

jest.mock("next/headers", () => ({
  headers: async () => ({ get: () => signature }),
}));
jest.mock("@/lib/stripe", () => ({
  ...jest.requireActual("@/lib/stripe"),
  getStripe: () => ({ webhooks: { constructEvent } }),
  retrieveCheckoutSession: jest.fn(),
}));
jest.mock("@/lib/register-team.server", () => ({ createTeamFromPayload: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    pendingRegistration: { updateMany: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
  },
}));

const claim = prisma.pendingRegistration.updateMany as jest.Mock;
const updatePending = prisma.pendingRegistration.update as jest.Mock;
const findPending = prisma.pendingRegistration.findUnique as jest.Mock;
const createTeam = createTeamFromPayload as jest.Mock;
const retrieve = retrieveCheckoutSession as jest.Mock;

const paidSession = {
  id: "cs_1",
  mode: "subscription",
  status: "complete",
  payment_status: "paid",
  metadata: { pendingId: "pending_1" },
} as unknown as Stripe.Checkout.Session;

const webhookRequest = () =>
  new NextRequest("http://localhost/api/stripe/webhook", { method: "POST", body: "{}" });
const verifyRequest = (body: object) =>
  new NextRequest("http://localhost/api/stripe/verify-session", {
    method: "POST",
    body: JSON.stringify(body),
  });

function pendingRegistration() {
  claim.mockResolvedValue({ count: 1 });
  findPending.mockResolvedValue({ id: "pending_1", status: "PROCESSING", payload: {} });
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  signature = "sig";
  constructEvent.mockReturnValue({ type: "checkout.session.completed", data: { object: paidSession } });
});

describe("POST /api/stripe/webhook", () => {
  it("refuse une requête sans signature", async () => {
    signature = null;
    expect((await webhook(webhookRequest())).status).toBe(400);
  });

  it("refuse une signature invalide", async () => {
    constructEvent.mockImplementation(() => {
      throw new Error("bad signature");
    });
    expect((await webhook(webhookRequest())).status).toBe(400);
    expect(claim).not.toHaveBeenCalled();
  });

  it("répond 500 et remet l'inscription en attente si la création des comptes échoue", async () => {
    pendingRegistration();
    createTeam.mockRejectedValue(new Error("db down"));

    expect((await webhook(webhookRequest())).status).toBe(500);
    expect(updatePending).toHaveBeenCalledWith({
      where: { id: "pending_1" },
      data: { status: "PENDING" },
    });
  });

  it("crée les comptes puis marque l'inscription terminée", async () => {
    pendingRegistration();
    createTeam.mockResolvedValue({ usersCreated: 3, companyId: "1" });

    expect((await webhook(webhookRequest())).status).toBe(200);
    expect(claim).toHaveBeenCalledWith({
      where: { id: "pending_1", status: "PENDING" },
      data: { status: "PROCESSING", stripeSessionId: "cs_1" },
    });
    expect(updatePending).toHaveBeenCalledWith({
      where: { id: "pending_1" },
      data: { status: "COMPLETED" },
    });
  });

  it("ne recrée pas les comptes d'une inscription déjà traitée", async () => {
    claim.mockResolvedValue({ count: 0 });
    findPending.mockResolvedValue({ id: "pending_1", status: "COMPLETED" });

    expect((await webhook(webhookRequest())).status).toBe(200);
    expect(createTeam).not.toHaveBeenCalled();
  });
});

describe("POST /api/stripe/verify-session", () => {
  it("refuse une requête sans sessionId", async () => {
    expect((await verifySession(verifyRequest({}))).status).toBe(400);
  });

  it("refuse une session inconnue de Stripe", async () => {
    retrieve.mockRejectedValue(new Error("No such checkout session"));
    expect((await verifySession(verifyRequest({ sessionId: "cs_x" }))).status).toBe(400);
  });

  it("répond 500 si la création des comptes échoue", async () => {
    retrieve.mockResolvedValue(paidSession);
    pendingRegistration();
    createTeam.mockRejectedValue(new Error("db down"));
    expect((await verifySession(verifyRequest({ sessionId: "cs_1" }))).status).toBe(500);
  });

  it("finalise une session payée", async () => {
    retrieve.mockResolvedValue(paidSession);
    pendingRegistration();
    createTeam.mockResolvedValue({ usersCreated: 3, companyId: "1" });

    const response = await verifySession(verifyRequest({ sessionId: "cs_1" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ finalized: true, usersCreated: 3 });
  });
});
