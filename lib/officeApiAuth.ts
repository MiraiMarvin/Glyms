import { NextRequest } from "next/server";
import { OFFICE_COOKIE_NAME, verifyOfficeToken } from "@/lib/officeAuth";
import { createHash, timingSafeEqual } from "node:crypto";

export async function isOfficeAuthenticated(request: NextRequest) {
  const token = request.cookies.get(OFFICE_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifyOfficeToken(token);
}

function safeEqual(value: string, expected: string): boolean {
  const digest = (input: string) => createHash("sha256").update(input).digest();
  return timingSafeEqual(digest(value), digest(expected));
}

export function validateOfficeCredentials(username: string, password: string): boolean {
  const expectedUsername = process.env.OFFICE_USERNAME;
  const expectedPassword = process.env.OFFICE_PASSWORD;
  if (!expectedUsername || !expectedPassword) return false;

  const usernameMatches = safeEqual(username, expectedUsername);
  const passwordMatches = safeEqual(password, expectedPassword);
  return usernameMatches && passwordMatches;
}
