import { SignJWT, jwtVerify } from "jose";

export const OFFICE_COOKIE_NAME = "office_token";

const OFFICE_TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8 hours

function getOfficeSecretKey() {
  const secret = process.env.OFFICE_JWT_SECRET;
  if (!secret) {
    throw new Error("OFFICE_JWT_SECRET environment variable is not set");
  }
  return new TextEncoder().encode(secret);
}

export async function createOfficeToken() {
  return new SignJWT({ scope: "office" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${OFFICE_TOKEN_TTL_SECONDS}s`)
    .sign(getOfficeSecretKey());
}

export async function verifyOfficeToken(token: string) {
  try {
    const result = await jwtVerify(token, getOfficeSecretKey());
    return result.payload.scope === "office";
  } catch {
    return false;
  }
}

export function getOfficeCookieMaxAge() {
  return OFFICE_TOKEN_TTL_SECONDS;
}
