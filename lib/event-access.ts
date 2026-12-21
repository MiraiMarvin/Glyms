import { prisma } from "@/lib/prisma";
import { getUserCompanyId } from "@/lib/company-access";

export type AccessResult =
  | { ok: true }
  | { ok: false; status: 404 | 403 };

/**
 * Creator, participant, invited user, or colleague of the creator for a public
 * event can read event-scoped data.
 */
export async function assertEventAccess(
  eventId: bigint,
  authUserId: string
): Promise<AccessResult> {
  const userId = BigInt(authUserId);
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      createdById: true,
      isPublic: true,
      users: { where: { id: userId }, select: { id: true } },
      notifications: {
        where: { userId, type: "EVENT_INVITATION" },
        select: { id: true },
        take: 1,
      },
      User_Event_createdByIdToUser: { select: { companyId: true } },
    },
  });
  if (!event) return { ok: false, status: 404 };
  if (
    event.createdById === userId ||
    event.users.length > 0 ||
    event.notifications.length > 0
  ) {
    return { ok: true };
  }

  const creatorCompanyId = event.User_Event_createdByIdToUser?.companyId;
  if (event.isPublic && creatorCompanyId) {
    const userCompanyId = await getUserCompanyId(authUserId);
    if (userCompanyId === creatorCompanyId) return { ok: true };
  }
  return { ok: false, status: 403 };
}

/**
 * Only the event creator may perform organizer actions.
 */
export async function assertEventCreator(
  eventId: bigint,
  authUserId: string
): Promise<AccessResult> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { createdById: true },
  });
  if (!event) return { ok: false, status: 404 };
  if (event.createdById?.toString() !== authUserId) {
    return { ok: false, status: 403 };
  }
  return { ok: true };
}
