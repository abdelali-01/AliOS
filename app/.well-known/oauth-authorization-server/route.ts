import { connection } from "next/server";
import { authorizationServerMetadata, CORS_HEADERS, oauthJson } from "@/lib/oauth";

// RFC 8414: the OAuth endpoints claude.ai uses to connect.
export async function GET() {
  await connection();
  return oauthJson(authorizationServerMetadata());
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
