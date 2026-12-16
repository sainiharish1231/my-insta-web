import { randomUUID } from "node:crypto";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getDb } from "@/lib/mongodb";
import { getInstagramAutomationAccountsWithTokensByHash, instagramAutomationOwnerHash } from "@/lib/server/instagram-automation";
import { hashScheduleOwnerKey, insertInstagramScheduledPost } from "@/lib/server/instagram-scheduled-posts";
import { publishFacebookPageVideo } from "@/lib/meta";

const COLLECTION = "instagram_bridge_automations";
const TIME_ZONE = "Asia/Kolkata";
const PUBLISH_AFTER_MINUTE = 17 * 60 + 15;
const GRAPH_VERSION = "v27.0";

function encryptionKey() {
  const configured = process.env.SCHEDULED_POSTS_ENCRYPTION_KEY || "";
  const key = Buffer.from(configured.replace(/^base64:/, ""), "base64");
  if (key.length !== 32) throw new Error("SCHEDULED_POSTS_ENCRYPTION_KEY must be base64 for exactly 32 random bytes.");
  return key;
}
function encryptToken(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}
function decryptToken(value: { iv: string; ciphertext: string; tag: string }) {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(value.iv, "base64"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

function indiaDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}

export async function saveInstagramBridgeAutomation(ownerKey: string, input: {
  sourceIgUserId: string;
  baselineMediaId: string;
  targetIgUserIds: string[];
  targetYouTubeAccounts?: Array<{ id: string; username: string; accessToken: string; refreshToken?: string }>;
  enabled: boolean;
}) {
  const db = await getDb();
  const collection = db.collection(COLLECTION);
  const ownerKeyHash = instagramAutomationOwnerHash(ownerKey);
  const scheduleOwnerKeyHash = hashScheduleOwnerKey(ownerKey);
  await collection.createIndex({ ownerKeyHash: 1 }, { unique: true });
  const existing = await collection.findOne({ ownerKeyHash });
  const sourceChanged = existing?.sourceIgUserId !== input.sourceIgUserId;
  const beingEnabled = Boolean(input.enabled && !existing?.enabled);
  const resetBaseline = !existing || sourceChanged || beingEnabled;
  await collection.updateOne(
    { ownerKeyHash },
    {
      $set: {
        ownerKeyHash,
        scheduleOwnerKeyHash,
        sourceIgUserId: input.sourceIgUserId,
        targetIgUserIds: [...new Set(input.targetIgUserIds)],
        targetYouTubeIds: [...new Set((input.targetYouTubeAccounts || []).map((account) => account.id))],
        enabled: input.enabled,
        updatedAt: new Date(),
        ...(resetBaseline ? { lastSourceMediaId: input.baselineMediaId, lastRunLocalDate: null, lastRunStatus: "ready" } : {}),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );
  const youtubeCollection = db.collection("instagram_bridge_youtube_accounts");
  for (const account of input.targetYouTubeAccounts || []) {
    await youtubeCollection.updateOne(
      { ownerKeyHash, channelId: account.id },
      { $set: { ownerKeyHash, channelId: account.id, username: account.username, accessToken: encryptToken(account.accessToken), ...(account.refreshToken ? { refreshToken: encryptToken(account.refreshToken) } : {}), updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
  }
  return getInstagramBridgeAutomation(ownerKey);
}

export async function getInstagramBridgeAutomation(ownerKey: string) {
  const db = await getDb();
  const row: any = await db.collection(COLLECTION).findOne({ ownerKeyHash: instagramAutomationOwnerHash(ownerKey) });
  if (!row) return null;
  return {
    enabled: Boolean(row.enabled),
    sourceIgUserId: row.sourceIgUserId,
    targetIgUserIds: Array.isArray(row.targetIgUserIds) ? row.targetIgUserIds : [],
    targetYouTubeIds: Array.isArray(row.targetYouTubeIds) ? row.targetYouTubeIds : [],
    lastSourceMediaId: row.lastSourceMediaId || "",
    lastRunLocalDate: row.lastRunLocalDate || null,
    lastRunStatus: row.lastRunStatus || "ready",
    lastRunMessage: row.lastRunMessage || "",
  };
}

async function uploadSourceVideoToCloudinary(mediaUrl: string, date: string) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "";
  const apiKey = process.env.CLOUDINARY_API_KEY || "";
  const apiSecret = process.env.CLOUDINARY_API_SECRET || "";
  const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "";
  if (!cloudName || ((!apiKey || !apiSecret) && !uploadPreset)) {
    throw new Error("Daily repost ke liye Cloudinary upload configuration missing hai.");
  }
  const folder = `instagram-bridge-auto/${date}`;
  const body = new FormData();
  body.append("file", mediaUrl);
  body.append("folder", folder);
  if (apiKey && apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const { generateCloudinarySignature } = await import("@/lib/cloudinary");
    const signature = await generateCloudinarySignature({ timestamp, folder });
    body.append("timestamp", String(timestamp));
    body.append("api_key", apiKey);
    body.append("signature", signature);
  } else {
    body.append("upload_preset", uploadPreset);
  }
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/video/upload`, { method: "POST", body });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !data.public_id) {
    throw new Error(data?.error?.message || "Cloudinary source video upload fail hua.");
  }
  const encodedId = String(data.public_id).split("/").map(encodeURIComponent).join("/");
  return `https://res.cloudinary.com/${cloudName}/video/upload/f_mp4,vc_h264:high,ac_aac,af_48000,q_auto:best,c_limit,w_1080,h_1920,so_0/${encodedId}.mp4`;
}

async function fetchLatestPlayableSource(account: { igUserId: string; token: string }) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${account.igUserId}/media`);
  url.searchParams.set("fields", "id,caption,media_type,media_product_type,media_url,timestamp");
  url.searchParams.set("limit", "50");
  url.searchParams.set("access_token", account.token);
  const response = await fetch(url, { cache: "no-store" });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data?.error?.message || "Primary Instagram posts load nahi huye.");
  const videos = (Array.isArray(data.data) ? data.data : []).filter((item: any) =>
    (item.media_type === "VIDEO" || item.media_type === "REELS") && item.id && item.media_url,
  );
  return videos.sort((a: any, b: any) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())[0] || null;
}

async function releaseClaim(collection: any, id: any, lockId: string, values: Record<string, unknown>) {
  await collection.updateOne(
    { _id: id, lockId },
    { $set: { ...values, updatedAt: new Date() }, $unset: { lockId: "", lockUntil: "" } },
  );
}

export async function runDueInstagramBridgeAutomation(appOrigin?: string) {
  const db = await getDb();
  const collection = db.collection(COLLECTION);
  const now = new Date();
  const { date, minutes } = indiaDateParts(now);
  const settings = await collection.find({ enabled: true }).toArray();
  const results: Array<Record<string, unknown>> = [];

  for (const setting of settings as any[]) {
    if (minutes < PUBLISH_AFTER_MINUTE) {
      results.push({ status: "waiting_for_5pm", date, sourceIgUserId: setting.sourceIgUserId });
      continue;
    }
    if (setting.lastRunLocalDate === date) {
      results.push({ status: setting.lastRunStatus || "done_today", date, sourceIgUserId: setting.sourceIgUserId });
      continue;
    }

    const lockId = randomUUID();
    const claimed = await collection.findOneAndUpdate(
      {
        _id: setting._id,
        enabled: true,
        lastRunLocalDate: { $ne: date },
        $or: [{ lockUntil: { $exists: false } }, { lockUntil: { $lte: now } }],
      },
      { $set: { lockId, lockUntil: new Date(now.getTime() + 4 * 60 * 1000) } },
      { returnDocument: "after" },
    );
    if (!claimed) {
      results.push({ status: "already_running", date, sourceIgUserId: setting.sourceIgUserId });
      continue;
    }

    try {
      const ids = [setting.sourceIgUserId, ...(setting.targetIgUserIds || [])];
      const accounts = await getInstagramAutomationAccountsWithTokensByHash(setting.ownerKeyHash, ids);
      const accountById = new Map<string, any>(accounts.map((account: any) => [account.igUserId, account] as const));
      const source: any = accountById.get(setting.sourceIgUserId);
      const targets: any[] = (setting.targetIgUserIds || []).map((id: string) => accountById.get(id)).filter(Boolean);
      if (!source || targets.length !== (setting.targetIgUserIds || []).length || (!targets.length && !(setting.targetYouTubeIds || []).length)) {
        throw new Error("Source ya selected target account sync nahi hai. Insta Video Bridge me settings phir se save karo.");
      }

      const media = await fetchLatestPlayableSource(source);
      if (!media || media.id === setting.lastSourceMediaId) {
        await releaseClaim(collection, setting._id, lockId, {
          lastRunLocalDate: date,
          lastRunStatus: "skipped_no_new_video",
          lastRunMessage: "Aaj primary account par naya Reel/video nahi mila; kal 5:15 PM IST par phir check hoga.",
        });
        results.push({ status: "skipped_no_new_video", date, sourceUsername: source.username });
        continue;
      }

      const hostedMediaUrl = await uploadSourceVideoToCloudinary(media.media_url, date);

      // The source Instagram account is connected through a Facebook Page. Repost
      // the source video to that Page as part of the same daily bridge run.
      const facebookPostKey = `${setting.ownerKeyHash}:${media.id}:${source.pageId}`;
      const facebookPosts = db.collection("instagram_bridge_facebook_posts");
      await facebookPosts.createIndex({ postKey: 1 }, { unique: true });
      const existingFacebookPost: any = await facebookPosts.findOne({ postKey: facebookPostKey });
      let shouldPublishFacebook = false;
      if (!existingFacebookPost) {
        try {
          await facebookPosts.insertOne({ postKey: facebookPostKey, ownerKeyHash: setting.ownerKeyHash, sourceMediaId: media.id, pageId: source.pageId, status: "publishing", createdAt: new Date(), updatedAt: new Date() });
          shouldPublishFacebook = true;
        } catch (error: any) {
          if (error?.code !== 11000) throw error;
        }
      } else if (existingFacebookPost.status === "error") {
        const retryClaim = await facebookPosts.updateOne(
          { _id: existingFacebookPost._id, status: "error" },
          { $set: { status: "publishing", updatedAt: new Date() }, $unset: { error: "" } },
        );
        shouldPublishFacebook = retryClaim.modifiedCount === 1;
      }
      if (shouldPublishFacebook) {
        try {
          const result = await publishFacebookPageVideo({
            pageId: source.pageId,
            token: source.token,
            mediaUrl: hostedMediaUrl,
            caption: typeof media.caption === "string" ? media.caption : "",
          });
          await facebookPosts.updateOne(
            { postKey: facebookPostKey },
            { $set: { status: "published", facebookVideoId: result.id, publishedAt: new Date(), updatedAt: new Date() } },
          );
        } catch (error: any) {
          await facebookPosts.updateOne(
            { postKey: facebookPostKey },
            { $set: { status: "error", error: String(error?.message || "Facebook Page video upload failed").slice(0, 500), updatedAt: new Date() } },
          );
          throw error;
        }
      }

      for (const target of targets) {
        await insertInstagramScheduledPost({
          ownerKeyHash: setting.scheduleOwnerKeyHash,
          automationKey: `${setting.ownerKeyHash}:${media.id}:${target.igUserId}`,
          igUserId: target.igUserId,
          username: target.username,
          accessToken: target.token,
          mediaUrl: hostedMediaUrl,
          caption: typeof media.caption === "string" ? media.caption : "",
          scheduledFor: now,
        });
      }

      const youtubeIds: string[] = setting.targetYouTubeIds || [];
      if (youtubeIds.length) {
        const youtubeRows = await db.collection("instagram_bridge_youtube_accounts").find({ ownerKeyHash: setting.ownerKeyHash, channelId: { $in: youtubeIds } }).toArray() as any[];
        if (youtubeRows.length !== youtubeIds.length) throw new Error("YouTube account token missing. Insta Video Bridge settings phir se save karo.");
        const appUrl = (appOrigin || process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "")).replace(/\/$/, "");
        if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL missing hai; YouTube auto upload ke liye deployed app URL set karo.");
        const title = String(media.caption || "Instagram video").split(/\r?\n/)[0].replace(/#[^\s#]+/g, "").trim().slice(0, 90) || "Instagram video";
        const isShort = media.media_product_type === "REELS" || media.media_type === "REELS";
        for (const row of youtubeRows) {
          const response = await fetch(`${appUrl}/api/youtube/upload`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accessToken: decryptToken(row.accessToken), refreshToken: row.refreshToken ? decryptToken(row.refreshToken) : undefined, videoUrl: hostedMediaUrl, title, description: `${media.caption || ""}\n\n${isShort ? "#Shorts " : ""}#Instagram`.trim(), keywords: ["Instagram", "Reels", ...(isShort ? ["Shorts"] : [])], privacy: "public", isShort }),
          });
          const result: any = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(`YouTube @${row.username} upload failed: ${result.error || response.statusText}`);
          if (result.accessToken) await db.collection("instagram_bridge_youtube_accounts").updateOne({ _id: row._id }, { $set: { accessToken: encryptToken(result.accessToken), updatedAt: new Date() } });
        }
      }

      await releaseClaim(collection, setting._id, lockId, {
        lastSourceMediaId: media.id,
        lastRunLocalDate: date,
        lastRunStatus: "queued_for_targets",
        lastRunMessage: `Nayi Reel/video source Facebook Page par post aur ${targets.length} Instagram target(s) aur ${(setting.targetYouTubeIds || []).length} YouTube channel(s) ke liye publish/queue hui.`,
        lastSourceTimestamp: media.timestamp ? new Date(media.timestamp) : null,
      });
      results.push({ status: "queued_for_targets", date, sourceMediaId: media.id, targetCount: targets.length, youtubeTargetCount: (setting.targetYouTubeIds || []).length });
    } catch (error: any) {
      await releaseClaim(collection, setting._id, lockId, {
        lastRunStatus: "error",
        lastRunMessage: String(error?.message || "Daily bridge automation failed").slice(0, 500),
      });
      results.push({ status: "error", date, sourceIgUserId: setting.sourceIgUserId, error: String(error?.message || "Daily bridge automation failed").slice(0, 500) });
    }
  }
  return results;
}
