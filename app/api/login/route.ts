// app/api/login/route.ts (Next.js API route)
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import jwt from "jsonwebtoken";
import { sendEmailTemplate } from "@/lib/brevo";
import { getJwtSecret } from "@/lib/jwt-secret";

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_EMAIL = 5;
const MAX_FAILURES_PER_IP = 20;

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email et mot de passe requis" },
        { status: 400 },
      );
    }

    const attemptEmail = String(email).toLowerCase().trim();
    const ip =
      req.headers.get("x-real-ip") ||
      req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      "unknown";
    const since = new Date(Date.now() - FAILURE_WINDOW_MS);
    const [emailFailures, ipFailures] = await Promise.all([
      prisma.loginAttempt.count({
        where: { email: attemptEmail, createdAt: { gte: since } },
      }),
      prisma.loginAttempt.count({ where: { ip, createdAt: { gte: since } } }),
    ]);

    if (
      emailFailures >= MAX_FAILURES_PER_EMAIL ||
      ipFailures >= MAX_FAILURES_PER_IP
    ) {
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez dans 15 minutes." },
        { status: 429 },
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      await prisma.loginAttempt.create({ data: { email: attemptEmail, ip } });
      return NextResponse.json(
        { error: "Email ou mot de passe incorrect" },
        { status: 401 },
      );
    }

    await prisma.loginAttempt.deleteMany({ where: { email: attemptEmail } });

    // Ajouter des points pour la première connexion
    if (!user.hasSeenOnboarding) {
      const { addPoints, POINT_ACTIONS } = await import("@/lib/points-badges");
      await addPoints(
        user.id,
        POINT_ACTIONS.FIRST_LOGIN,
        "first_login",
        `Bienvenue sur la plateforme !`,
      );

      // Marquer l'utilisateur comme ayant vu l'onboarding
      await prisma.user.update({
        where: { id: user.id },
        data: { hasSeenOnboarding: true },
      });
    }

    // Envoyer le mail de bienvenue à la première connexion
    if (!user.welcomeEmailSent) {
      const recipientEmail = process.env.NODE_ENV === "development"
        ? process.env.BREVO_TEST_EMAIL || "glyms.app@gmail.com"
        : user.email;

      sendEmailTemplate({
        to: [{ email: recipientEmail, name: `${user.firstName} ${user.lastName}` }],
        templateId: Number(process.env.BREVO_TEMPLATE_ID_WELCOME_COLLABORATEUR),
        params: { FIRSTNAME: user.firstName },
      }).catch(err => console.error("Erreur envoi mail bienvenue:", err));

      await prisma.user.update({
        where: { id: user.id },
        data: { welcomeEmailSent: true },
      });
    }

    // Créer un token JWT avec id, email, name, role
    const token = jwt.sign(
      {
        id: user.id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
      getJwtSecret(),
      { expiresIn: "7d" },
    );

    const response = NextResponse.json({
      user: {
        id: user.id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        companyId: user.companyId?.toString() || null,
      },
    });

    response.cookies.set("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: "/",
    });

    return response;
  } catch (error) {
    console.error("Erreur lors de la connexion:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
