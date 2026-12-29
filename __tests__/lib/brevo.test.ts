/**
 * @jest-environment node
 */
import { sendEmailTemplate } from "@/lib/brevo";

const mockSendTransacEmail = jest.fn();
jest.mock("@getbrevo/brevo", () => ({
  BrevoClient: jest.fn(() => ({
    transactionalEmails: {
      sendTransacEmail: (...args: unknown[]) => mockSendTransacEmail(...args),
    },
  })),
}));

const env = process.env as Record<string, string | undefined>;
const send = () =>
  sendEmailTemplate({ to: [{ email: "user@example.com", name: "User" }], templateId: 1 });
const recipients = () => mockSendTransacEmail.mock.calls[0][0].to;

beforeEach(() => {
  mockSendTransacEmail.mockReset();
  delete env.BREVO_TEST_EMAIL;
});

afterAll(() => {
  env.NODE_ENV = "test";
});

describe("sendEmailTemplate", () => {
  it("n'envoie rien en local sans BREVO_TEST_EMAIL", async () => {
    env.NODE_ENV = "development";
    await expect(send()).rejects.toThrow("BREVO_TEST_EMAIL");
    expect(mockSendTransacEmail).not.toHaveBeenCalled();
  });

  it("redirige vers BREVO_TEST_EMAIL en local", async () => {
    env.NODE_ENV = "development";
    env.BREVO_TEST_EMAIL = "dev@example.com";
    await send();
    expect(recipients()).toEqual([{ email: "dev@example.com", name: "User" }]);
  });

  it("envoie au vrai destinataire hors local", async () => {
    env.NODE_ENV = "production";
    env.BREVO_TEST_EMAIL = "dev@example.com";
    await send();
    expect(recipients()).toEqual([{ email: "user@example.com", name: "User" }]);
  });
});
