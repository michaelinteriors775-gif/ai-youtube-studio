import { connection } from "next/server";
import { providerStatuses } from "@/server/providers/registry";

/**
 * GET /api/integrations
 * Reports which providers are configured. Only booleans and env var *names*
 * are returned — never values.
 */
export async function GET() {
  // Read env at request time, not at build time.
  await connection();
  return Response.json(
    { providers: providerStatuses(), checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
