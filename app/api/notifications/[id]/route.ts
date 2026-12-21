import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/server-auth";

// PATCH - Marquer une notification comme lue
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const auth = await requireAuthUser(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const owned = await prisma.notification.findFirst({
      where: { id: BigInt(id), userId: auth.userId },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Notification non trouvée" }, { status: 404 });
    }

    const notification = await prisma.notification.update({
      where: {
        id: owned.id,
      },
      data: {
        read: true,
      },
    });

    // Convertir BigInt en string pour JSON
    const serialized = {
      id: notification.id.toString(),
      userId: notification.userId.toString(),
      message: notification.message,
      read: notification.read,
      type: notification.type,
      eventId: notification.eventId?.toString() || null,
      createdAt: notification.createdAt.toISOString(),
    };

    return NextResponse.json(serialized);
  } catch (error) {
    console.error("Erreur mise à jour notification:", error);
    return NextResponse.json(
      { error: "Erreur serveur" },
      { status: 500 }
    );
  }
}

// DELETE - Supprimer une notification
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const auth = await requireAuthUser(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { count } = await prisma.notification.deleteMany({
      where: {
        id: BigInt(id),
        userId: auth.userId,
      },
    });
    if (count === 0) {
      return NextResponse.json({ error: "Notification non trouvée" }, { status: 404 });
    }

    return NextResponse.json({ message: "Notification supprimée" });
  } catch (error) {
    console.error("Erreur suppression notification:", error);
    return NextResponse.json(
      { error: "Erreur serveur" },
      { status: 500 }
    );
  }
}
