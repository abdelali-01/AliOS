import { connection } from "next/server";
import { CORS_HEADERS, oauthJson, protectedResourceMetadata } from "@/lib/oauth";

// RFC 9728: tells claude.ai which authorization server guards /api/mcp.
export async function GET() {
  await connection();
  return oauthJson(protectedResourceMetadata());
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
