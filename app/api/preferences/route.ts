import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuthUser } from "@/lib/server-auth";

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get('userId');
    const eventId = url.searchParams.get('eventId');

    const auth = await requireAuthUser(request, userId);
    if (!auth.ok) {
      return NextResponse.json({ message: auth.error }, { status: auth.status });
    }

    if (!userId || !eventId) {
      return NextResponse.json(
        { message: 'userId et eventId sont requis' },
        { status: 400 }
      );
    }

    const preference = await prisma.eventUserPreference.findUnique({
      where: {
        userId_eventId: {
          userId: BigInt(userId),
          eventId: BigInt(eventId),
        },
      },
    });

    if (!preference) {
      return NextResponse.json(
        { message: 'Aucune préférence trouvée pour cet utilisateur et cet événement' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      JSON.parse(
        JSON.stringify(preference, (_, value) =>
          typeof value === "bigint" ? value.toString() : value,
        ),
      ),
      { status: 200 },
    );
  } catch (error) {
    console.error('Erreur récupération préférence :', error);
    return NextResponse.json(
      { message: 'Erreur serveur interne' },
      { status: 500 }
    );
  }
}
