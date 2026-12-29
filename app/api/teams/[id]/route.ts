import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/server-auth";
import { getTeamCompanyId, isCompanyAdmin } from "@/lib/company-access";

function safeJson(obj: unknown) {
  return JSON.parse(
    JSON.stringify(obj, (_, value) =>
      typeof value === "bigint" ? value.toString() : value
    )
  );
}

// DELETE - Supprimer une team
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: teamId } = await params;

    const auth = await requireAuthUser(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const companyId = await getTeamCompanyId(BigInt(teamId));
    if (!(await isCompanyAdmin(auth.userId.toString(), companyId))) {
      return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
    }

    // D'abord, retirer tous les utilisateurs de cette team
    await prisma.user.updateMany({
      where: {
        teamId: BigInt(teamId)
      },
      data: {
        teamId: null
      }
    });

    // Ensuite, supprimer la team
    await prisma.team.delete({
      where: {
        id: BigInt(teamId)
      }
    });

    return NextResponse.json(safeJson({ 
      message: "Team supprimée avec succès"
    }), { status: 200 });
  } catch (error) {
    console.error("Erreur suppression team:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
