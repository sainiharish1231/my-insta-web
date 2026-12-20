import { NextRequest, NextResponse } from "next/server";
import { registerInstagramAutomationAccounts } from "@/lib/server/instagram-automation";
import { getInstagramBridgeAutomation, saveInstagramBridgeAutomation, setInstagramBridgeFacebookPageEnabled } from "@/lib/server/instagram-bridge-automation";

export const runtime = "nodejs";

function getOwnerKey(request: NextRequest) {
  const value = request.headers.get("x-instagram-owner-key") || "";
  return /^[a-f0-9]{64}$/i.test(value) ? value : "";
}

export async function GET(request: NextRequest) {
  const ownerKey = getOwnerKey(request);
  if (!ownerKey) return NextResponse.json({ error: "Instagram owner key invalid hai." }, { status: 401 });
  try {
    return NextResponse.json({ settings: await getInstagramBridgeAutomation(ownerKey) });
  } catch (error: any) {
    console.error("[instagram-bridge-auto] Settings load failed:", error);
    return NextResponse.json({ error: "Daily repost settings load nahi hui." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const ownerKey = getOwnerKey(request);
  if (!ownerKey) return NextResponse.json({ error: "Instagram owner key invalid hai." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const sourceIgUserId = typeof body.sourceIgUserId === "string" ? body.sourceIgUserId.trim() : "";
  const baselineMediaId = typeof body.baselineMediaId === "string" ? body.baselineMediaId.trim() : "";
  const targetIgUserIds = Array.isArray(body.targetIgUserIds)
    ? [...new Set(body.targetIgUserIds.filter((id: unknown) => typeof id === "string").map((id: string) => id.trim()).filter(Boolean))].slice(0, 20)
    : [];
  const requestedFacebookPageIds = Array.isArray(body.targetFacebookPageIds)
    ? [...new Set(body.targetFacebookPageIds.filter((id: unknown) => typeof id === "string").map((id: string) => id.trim()).filter(Boolean))].slice(0, 20)
    : null;
  const targetYouTubeAccounts = Array.isArray(body.targetYouTubeAccounts)
    ? body.targetYouTubeAccounts.slice(0, 10).map((account: any) => ({
        id: typeof account?.id === "string" ? account.id.trim() : "",
        username: typeof account?.username === "string" ? account.username.trim().slice(0, 100) : "YouTube account",
        accessToken: typeof account?.accessToken === "string" ? account.accessToken.trim() : "",
        refreshToken: typeof account?.refreshToken === "string" ? account.refreshToken.trim() : "",
      })).filter((account: any) => account.id && account.accessToken)
    : [];
  const enabled = body.enabled === true;
  const accounts = Array.isArray(body.accounts) ? body.accounts.slice(0, 20) : [];
  if (!sourceIgUserId || !baselineMediaId || (enabled && !targetIgUserIds.length && !targetYouTubeAccounts.length)) {
    return NextResponse.json({ error: "Source video aur kam se kam ek Instagram ya YouTube target select karo." }, { status: 400 });
  }
  if (targetIgUserIds.includes(sourceIgUserId)) {
    return NextResponse.json({ error: "Primary account ko target me select nahi kar sakte." }, { status: 400 });
  }
  const requiredIds = new Set([sourceIgUserId, ...targetIgUserIds]);
  const selectedAccounts = accounts.filter((account: any) => requiredIds.has(String(account?.id || "")));
  if ([...requiredIds].some((id) => !selectedAccounts.some((account: any) => account?.id === id && account?.username && account?.pageId && account?.token))) {
    return NextResponse.json({ error: "Source/target account ka page token missing hai. Instagram accounts reconnect karke phir save karo." }, { status: 400 });
  }
  const targetFacebookPageIds = requestedFacebookPageIds === null
    ? selectedAccounts.filter((account: any) => targetIgUserIds.includes(String(account.id)) && account.pageId && account.pageId !== selectedAccounts.find((row: any) => row.id === sourceIgUserId)?.pageId).map((account: any) => String(account.pageId))
    : requestedFacebookPageIds.filter((pageId: string) => selectedAccounts.some((account: any) => targetIgUserIds.includes(String(account.id)) && account.pageId === pageId));

  try {
    await registerInstagramAutomationAccounts(ownerKey, selectedAccounts, { subscribeWebhooks: false });
    const settings = await saveInstagramBridgeAutomation(ownerKey, {
      sourceIgUserId,
      baselineMediaId,
      targetIgUserIds,
      targetFacebookPageIds,
      targetYouTubeAccounts,
      enabled,
    });
    return NextResponse.json({ settings });
  } catch (error: any) {
    console.error("[instagram-bridge-auto] Settings save failed:", error);
    return NextResponse.json({ error: error?.message || "Daily repost automation save nahi hui." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const ownerKey = getOwnerKey(request);
  if (!ownerKey) return NextResponse.json({ error: "Instagram owner key invalid hai." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const pageId = typeof body.pageId === "string" ? body.pageId.trim() : "";
  const enabled = body.enabled === true;
  if (!pageId) return NextResponse.json({ error: "Facebook Page ID missing hai." }, { status: 400 });
  try {
    await setInstagramBridgeFacebookPageEnabled(ownerKey, pageId, enabled);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("[instagram-bridge-auto] Facebook Page setting update failed:", error);
    return NextResponse.json({ error: "Facebook Page setting update nahi hui." }, { status: 503 });
  }
}
