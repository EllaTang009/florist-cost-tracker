import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({
      status: "ok",
      app: "florist-cost-tracker",
      database: "up",
    });
  } catch {
    return Response.json(
      { status: "degraded", app: "florist-cost-tracker", database: "down" },
      { status: 500 }
    );
  }
}
