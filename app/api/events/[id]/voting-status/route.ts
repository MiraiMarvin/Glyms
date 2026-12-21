import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getEventVotingStatus } from "@/lib/event-voting";
import { requireAuthUser } from "@/lib/server-auth";
import { assertEventAccess } from "@/lib/event-access";

function safeJson(obj: unknown) {
  return JSON.parse(
    JSON.stringify(obj, (_, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const eventId = BigInt(id);

    const auth = await requireAuthUser(request);
    if (!auth.ok) {
      return NextResponse.json({ message: auth.error }, { status: auth.status });
    }

    const access = await assertEventAccess(eventId, auth.userId.toString());
    if (!access.ok) {
      return NextResponse.json({ message: "Accès refusé" }, { status: access.status });
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true },
    });

    if (!event) {
      return NextResponse.json(
        { message: "Événement non trouvé" },
        { status: 404 },
      );
    }

    const status = await getEventVotingStatus(prisma, eventId);
    return NextResponse.json(safeJson(status), { status: 200 });
  } catch (error) {
    console.error("Erreur voting-status:", error);
    return NextResponse.json(
      { message: "Erreur serveur interne" },
      { status: 500 },
    );
  }
}
