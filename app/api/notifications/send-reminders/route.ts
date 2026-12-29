import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCronRequest } from "@/lib/cron-auth";

export async function POST(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    // Calculer la date de demain (24h à partir de maintenant)
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setHours(tomorrow.getHours() + 24);

    // Calculer la date dans 48h (pour avoir une fenêtre de 24h)
    const dayAfterTomorrow = new Date(now);
    dayAfterTomorrow.setHours(dayAfterTomorrow.getHours() + 48);

    // Récupérer tous les événements qui commencent dans les prochaines 24-48h
    const upcomingEvents = await prisma.event.findMany({
      where: {
        startDate: {
          gte: tomorrow,
          lte: dayAfterTomorrow,
        },
        state: {
          not: 'CANCELLED', // Ne pas envoyer de rappels pour les événements annulés
        },
      },
      include: {
        users: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    let notificationsSent = 0;

    // Pour chaque événement, créer des notifications pour tous les participants
    for (const event of upcomingEvents) {
      // Vérifier si des notifications de rappel ont déjà été envoyées pour cet événement
      const existingReminders = await prisma.notification.findFirst({
        where: {
          eventId: event.id,
          type: 'EVENT_REMINDER',
        },
      });

      // Ne pas envoyer de rappel si un a déjà été envoyé
      if (existingReminders) {
        continue;
      }

      // Créer une notification pour chaque participant
      for (const user of event.users) {
        await prisma.notification.create({
          data: {
            userId: user.id,
            message: `N'oubliez pas "${event.title}" à lieu demain !`,
            type: 'EVENT_REMINDER',
            eventId: event.id,
          },
        });
        notificationsSent++;
      }
    }

    return NextResponse.json({
      message: 'Rappels envoyés avec succès',
      eventsProcessed: upcomingEvents.length,
      notificationsSent,
    });
  } catch (error) {
    console.error("Erreur lors de l'envoi des rappels:", error);
    return NextResponse.json(
      { error: "Erreur lors de l'envoi des rappels" },
      { status: 500 }
    );
  }
}

export const GET = POST;
