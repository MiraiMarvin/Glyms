import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCronRequest } from "@/lib/cron-auth";

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { count } = await prisma.pendingRegistration.deleteMany({
      where: {
        createdAt: { lt: new Date(Date.now() - RETENTION_MS) },
        status: { not: "PROCESSING" },
      },
    });

    return NextResponse.json({ deleted: count });
  } catch (error) {
    console.error("Erreur purge des inscriptions en attente:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

export const GET = POST;
