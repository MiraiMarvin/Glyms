import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmailTemplate } from "@/lib/brevo";

const RESET_TOKEN_LIFETIME_MS = 60 * 60 * 1000;
const SUCCESS_MESSAGE =
  "Si cet email existe dans notre système, un lien de récupération sera envoyé.";

export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json();

    // Validation de l'email
    if (!email?.trim()) {
      return NextResponse.json(
        { error: "L'adresse email est requise" },
        { status: 400 }
      );
    }

    // Validation du format email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: "Format d'email invalide" },
        { status: 400 }
      );
    }

    // Vérifier si l'utilisateur existe
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
      select: { id: true, email: true, firstName: true, lastName: true },
    });

    if (!user) {
      // Pour des raisons de sécurité, on ne révèle pas si l'email existe ou non
      return NextResponse.json(
        { message: SUCCESS_MESSAGE },
        { status: 200 }
      );
    }

    // Générer un token de récupération cryptographiquement sécurisé
    const resetToken = randomBytes(32).toString("hex");

    await prisma.passwordResetToken.create({
      data: {
        token: resetToken,
        email: user.email,
        userId: user.id,
        expiresAt: new Date(Date.now() + RESET_TOKEN_LIFETIME_MS),
      },
    });

    // Créer le lien de récupération
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3001";
    const resetLink = `${baseUrl}/reset-password?token=${resetToken}&email=${encodeURIComponent(user.email)}`;

    try {
      const isDevelopment = process.env.NODE_ENV === "development";
      const recipientEmail = isDevelopment
        ? process.env.BREVO_TEST_EMAIL || "glyms.app@gmail.com"
        : user.email;

      await sendEmailTemplate({
        to: [{ email: recipientEmail, name: `${user.firstName} ${user.lastName}` }],
        templateId: Number(process.env.BREVO_TEMPLATE_ID_RESET_PASSWORD),
        params: {
          USER_EMAIL: user.email,
          RESET_LINK: resetLink,
          FIRSTNAME: user.firstName,
        },
      });
    } catch (emailError) {
      console.error("Erreur lors de l'envoi de l'email:", emailError);
      return NextResponse.json(
        { error: "Erreur lors de l'envoi de l'email" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { message: SUCCESS_MESSAGE },
      { status: 200 }
    );
  } catch (error) {
    console.error("Erreur dans forgot-password:", error);
    return NextResponse.json(
      { error: "Erreur interne du serveur" },
      { status: 500 }
    );
  }
}
