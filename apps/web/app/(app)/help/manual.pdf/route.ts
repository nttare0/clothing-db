import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { MANUAL_PDF_BASE64, MANUAL_PDF_FILENAME } from "@/lib/server/manual-pdf";

// The manual is served only to signed-in staff. It contains no store data,
// but the Help area is now private, so the file itself is gated too —
// a public URL would defeat the privacy of the page.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const store = await cookies();
  if (!store.has("clothflow_session")) {
    return NextResponse.redirect(new URL("/signin", request.url), 307);
  }
  const body = Buffer.from(MANUAL_PDF_BASE64, "base64");
  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(body.length),
      "Content-Disposition": `inline; filename="${MANUAL_PDF_FILENAME}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
