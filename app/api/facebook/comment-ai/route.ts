import { NextRequest, NextResponse } from "next/server";
import { getFacebookCommentAiSettings, saveFacebookCommentAiSettings } from "@/lib/server/facebook-comment-automation";

export const runtime = "nodejs";

function getOwnerKey(request: NextRequest) {
  const value = request.headers.get("x-instagram-owner-key") || "";
  return /^[a-f0-9]{64}$/i.test(value) ? value : "";
}

export async function GET(request: NextRequest) {
  const ownerKey = getOwnerKey(request);
  if (!ownerKey) return NextResponse.json({ error: "Account owner key invalid hai." }, { status: 401 });
  try {
    return NextResponse.json({ settings: await getFacebookCommentAiSettings(ownerKey) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Facebook AI reply settings load nahi hui." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const ownerKey = getOwnerKey(request);
  if (!ownerKey) return NextResponse.json({ error: "Account owner key invalid hai." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const pageIds = Array.isArray(body.pageIds) ? [...new Set(body.pageIds.filter((id: unknown) => typeof id === "string").map((id: string) => id.trim()).filter(Boolean))].slice(0, 20) : [];
  const enabled = body.enabled === true;
  const instructions = typeof body.instructions === "string" ? body.instructions.slice(0, 1000) : "";
  const publicReply = typeof body.publicReply === "string" ? body.publicReply.trim().slice(0, 1000) : "";
  const privateReply = typeof body.privateReply === "string" ? body.privateReply.trim().slice(0, 1000) : "";
  if (enabled && !pageIds.length) return NextResponse.json({ error: "Kam se kam ek Facebook Page select karo." }, { status: 400 });
  if (enabled && (!publicReply || !privateReply)) return NextResponse.json({ error: "Facebook auto-reply aur auto-DM ke dono message likho." }, { status: 400 });
  if (Buffer.byteLength(publicReply, "utf8") > 1000 || Buffer.byteLength(privateReply, "utf8") > 1000) return NextResponse.json({ error: "Public reply aur DM 1,000 UTF-8 bytes se chhote rakho." }, { status: 400 });
  try {
    const settings = await saveFacebookCommentAiSettings(ownerKey, { pageIds, enabled, instructions, publicReply, privateReply });
    return NextResponse.json({ settings });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Facebook AI reply settings save nahi hui." }, { status: 503 });
  }
}
