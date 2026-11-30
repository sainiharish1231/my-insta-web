import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { instagramAutomationOwnerHash } from "@/lib/server/instagram-automation";

export const runtime = "nodejs";

function ownerKeyFrom(request: NextRequest) {
  const value = request.headers.get("x-instagram-owner-key") || "";
  return /^[a-f0-9]{64}$/i.test(value) ? value : "";
}

export async function GET(request: NextRequest) {
  const ownerKey = ownerKeyFrom(request);
  if (!ownerKey) return NextResponse.json({ error: "Account owner key invalid hai." }, { status: 401 });
  try {
    const db = await getDb();
    const ownerKeyHash = instagramAutomationOwnerHash(ownerKey);
    const pages = await db.collection("instagram_automation_accounts").find(
      { ownerKeyHash },
      { projection: { pageId: 1, username: 1 } },
    ).toArray();
    const pageIds = [...new Set(pages.map((page: any) => String(page.pageId || "")).filter(Boolean))];
    if (!pageIds.length) return NextResponse.json({ comments: [], invites: [], pages: [] });
    const [comments, invites] = await Promise.all([
      db.collection("facebook_comment_ai_events").find({ pageId: { $in: pageIds } }).sort({ createdAt: -1 }).limit(100).toArray(),
      db.collection("facebook_follow_invite_logs").find({ ownerKeyHash }).sort({ inviteSentAt: -1 }).limit(100).toArray(),
    ]);
    const pageNames = new Map(pages.map((page: any) => [String(page.pageId), `Page linked to @${String(page.username || "instagram")}`]));
    return NextResponse.json({
      comments: comments.map((row: any) => ({ id: String(row._id), pageId: row.pageId, pageName: pageNames.get(row.pageId) || "Facebook Page", commenterName: row.commenterName || "Facebook user", commentText: row.commentText || "", replyText: row.replyText || "", status: row.status || "unknown", error: row.error || "", commentId: row.commentId, createdAt: row.createdAt, repliedAt: row.repliedAt })),
      invites: invites.map((row: any) => ({ id: String(row._id), pageId: row.pageId, pageName: pageNames.get(row.pageId) || row.pageName || "Facebook Page", inviteeName: row.inviteeName || "", inviteeProfileUrl: row.inviteeProfileUrl || "", inviteSentAt: row.inviteSentAt, note: row.note || "" })),
      pages: pages.map((page: any) => ({ id: String(page.pageId), name: `Page linked to @${String(page.username || "instagram")}` })),
    });
  } catch (error: any) {
    console.error("[facebook-activity] Activity load failed:", error);
    return NextResponse.json({ error: error?.message || "Facebook activity load nahi hui." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const ownerKey = ownerKeyFrom(request);
  if (!ownerKey) return NextResponse.json({ error: "Account owner key invalid hai." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const pageId = typeof body.pageId === "string" ? body.pageId.trim() : "";
  const inviteeName = typeof body.inviteeName === "string" ? body.inviteeName.trim().slice(0, 160) : "";
  const inviteeProfileUrl = typeof body.inviteeProfileUrl === "string" ? body.inviteeProfileUrl.trim().slice(0, 500) : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
  if (!pageId || (!inviteeName && !inviteeProfileUrl)) return NextResponse.json({ error: "Page select karo aur invitee ka naam ya profile link do." }, { status: 400 });
  if (inviteeProfileUrl) {
    try {
      const url = new URL(inviteeProfileUrl);
      if (url.protocol !== "https:" || !/(^|\.)facebook\.com$/.test(url.hostname)) throw new Error();
    } catch {
      return NextResponse.json({ error: "Profile link valid Facebook HTTPS URL hona chahiye." }, { status: 400 });
    }
  }
  try {
    const db = await getDb();
    const ownerKeyHash = instagramAutomationOwnerHash(ownerKey);
    const page = await db.collection("instagram_automation_accounts").findOne({ ownerKeyHash, pageId }, { projection: { pageId: 1, username: 1 } });
    if (!page) return NextResponse.json({ error: "Yeh Facebook Page aapke connected accounts mein nahi mila." }, { status: 404 });
    const inviteSentAt = body.inviteSentAt ? new Date(body.inviteSentAt) : new Date();
    if (Number.isNaN(inviteSentAt.getTime())) return NextResponse.json({ error: "Invite date valid nahi hai." }, { status: 400 });
    const result = await db.collection("facebook_follow_invite_logs").insertOne({
      ownerKeyHash,
      pageId,
      pageName: `Page linked to @${String(page.username || "instagram")}`,
      inviteeName,
      inviteeProfileUrl,
      note,
      inviteSentAt,
      source: "manual_meta_business_suite",
      createdAt: new Date(),
    });
    return NextResponse.json({ success: true, invite: { id: String(result.insertedId), pageId, pageName: `Page linked to @${String(page.username || "instagram")}`, inviteeName, inviteeProfileUrl, note, inviteSentAt } });
  } catch (error: any) {
    console.error("[facebook-activity] Invite log save failed:", error);
    return NextResponse.json({ error: error?.message || "Invite log save nahi hua." }, { status: 503 });
  }
}
