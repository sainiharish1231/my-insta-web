import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";

const GRAPH_VERSION = "v27.0";

function encryptionKey() {
  const configured = process.env.SCHEDULED_POSTS_ENCRYPTION_KEY || "";
  const key = Buffer.from(configured.replace(/^base64:/, ""), "base64");
  if (key.length !== 32) {
    throw new Error("SCHEDULED_POSTS_ENCRYPTION_KEY must be base64 for exactly 32 random bytes.");
  }
  return key;
}

export function instagramAutomationOwnerHash(ownerKey: string) {
  return createHash("sha256").update(ownerKey).digest("hex");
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

export async function registerInstagramAutomationAccounts(ownerKey: string, accounts: any[], options: { subscribeWebhooks?: boolean } = {}) {
  const db = await getDb();
  const collection = db.collection("instagram_automation_accounts");
  const ownerKeyHash = instagramAutomationOwnerHash(ownerKey);
  const warnings: string[] = [];

  for (const account of accounts) {
    const id = typeof account?.id === "string" ? account.id.trim() : "";
    const username = typeof account?.username === "string" ? account.username.trim().slice(0, 100) : "";
    const pageId = typeof account?.pageId === "string" ? account.pageId.trim() : "";
    const token = typeof account?.token === "string" ? account.token.trim() : "";
    if (!id || !username || !pageId || !token) continue;

    await collection.updateOne(
      { igUserId: id },
      {
        $set: {
          igUserId: id,
          username,
          pageId,
          ownerKeyHash,
          accessToken: encryptToken(token),
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true },
    );

    if (options.subscribeWebhooks === false) continue;
    const subscription = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/subscribed_apps`);
    subscription.searchParams.set("subscribed_fields", "feed,messages,messaging_postbacks");
    subscription.searchParams.set("access_token", token);
    const response = await fetch(subscription, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      warnings.push(`${username}: webhook subscription not enabled (${data.error?.message || "Meta permission missing"}).`);
    }
  }

  return { registered: accounts.length, warnings };
}

export async function listInstagramAutomationAccounts(ownerKey: string) {
  const db = await getDb();
  return db.collection("instagram_automation_accounts")
    .find(
      { ownerKeyHash: instagramAutomationOwnerHash(ownerKey) },
      { projection: { igUserId: 1, username: 1, pageId: 1 } },
    )
    .sort({ username: 1 })
    .toArray();
}

export async function getInstagramAutomationAccountsWithTokens(ownerKey: string, igUserIds: string[]) {
  return getInstagramAutomationAccountsWithTokensByHash(instagramAutomationOwnerHash(ownerKey), igUserIds);
}

export async function getInstagramAutomationAccountsWithTokensByHash(ownerKeyHash: string, igUserIds: string[]) {
  const ids = [...new Set(igUserIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))];
  if (!ids.length) return [];
  const db = await getDb();
  const rows = await db.collection("instagram_automation_accounts")
    .find({ ownerKeyHash, igUserId: { $in: ids } })
    .toArray();
  return rows.map((row: any) => ({
    igUserId: row.igUserId,
    username: row.username,
    pageId: row.pageId,
    token: decryptToken(row.accessToken),
  }));
}

export async function getInstagramAutomationPagesWithTokensByHash(ownerKeyHash: string, pageIds: string[]) {
  const ids = [...new Set(pageIds.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))];
  if (!ids.length) return [];
  const db = await getDb();
  const rows = await db.collection("instagram_automation_accounts")
    .find({ ownerKeyHash, pageId: { $in: ids } })
    .toArray();
  return rows.map((row: any) => ({
    pageId: row.pageId,
    igUserId: row.igUserId,
    username: row.username,
    token: decryptToken(row.accessToken),
  }));
}

export async function listInstagramAutomations(ownerKey: string, igUserId: string, triggerType: "dm" | "reel_comment" = "dm") {
  const db = await getDb();
  const triggerFilter = triggerType === "dm"
    ? { $or: [{ triggerType: "dm" }, { triggerType: { $exists: false } }] }
    : { triggerType };
  const rows = await db.collection("instagram_dm_automations")
    .find({ ownerKeyHash: instagramAutomationOwnerHash(ownerKey), igUserId, ...triggerFilter })
    .sort({ createdAt: -1 })
    .limit(20)
    .toArray();
  return rows.map((row: any) => ({
    id: row._id.toString(),
    keyword: row.keyword,
    reply: row.reply,
    matchType: row.matchType,
    enabled: row.enabled,
    triggerType: row.triggerType || "dm",
    dmReply: row.dmReply || "",
  }));
}

export async function saveInstagramAutomation(ownerKey: string, input: {
  id?: string;
  igUserId: string;
  keyword: string;
  reply: string;
  dmReply?: string;
  matchType: "contains" | "exact" | "any";
  enabled: boolean;
  triggerType?: "dm" | "reel_comment";
}) {
  const db = await getDb();
  const ownerKeyHash = instagramAutomationOwnerHash(ownerKey);
  const collection = db.collection("instagram_dm_automations");
  const existingId = input.id && ObjectId.isValid(input.id) ? new ObjectId(input.id) : null;
  if (!existingId) {
    const count = await collection.countDocuments({ ownerKeyHash, igUserId: input.igUserId });
    if (count >= 20) throw new Error("Ek Instagram account par maximum 20 keyword rules rakh sakte ho.");
  }
  const filter = existingId
    ? { _id: existingId, ownerKeyHash, igUserId: input.igUserId }
    : null;
  const values = {
    ownerKeyHash,
    igUserId: input.igUserId,
    triggerType: input.triggerType || "dm",
    keyword: input.keyword,
    normalizedKeyword: input.keyword.trim().toLocaleLowerCase(),
    reply: input.reply,
    dmReply: input.dmReply || "",
    matchType: input.matchType,
    enabled: input.enabled,
    updatedAt: new Date(),
  };

  if (filter) {
    const result = await collection.updateOne(filter, { $set: values });
    if (result.matchedCount !== 1) throw new Error("Automation rule nahi mila.");
    return input.id;
  }

  const result = await collection.insertOne({ ...values, createdAt: new Date() });
  return result.insertedId.toString();
}

export async function deleteInstagramAutomation(ownerKey: string, igUserId: string, id: string) {
  if (!ObjectId.isValid(id)) return false;
  const db = await getDb();
  const result = await db.collection("instagram_dm_automations").deleteOne({
    _id: new ObjectId(id),
    ownerKeyHash: instagramAutomationOwnerHash(ownerKey),
    igUserId,
  });
  return result.deletedCount === 1;
}

async function sendInstagramTextReply(pageId: string, token: string, recipientId: string, text: string) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/messages`);
  url.searchParams.set("access_token", token);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: recipientId }, message: { text } }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    throw new Error(data.error?.message || `Instagram message send failed for Page ${pageId}.`);
  }
}

export async function processInstagramMessageWebhook(payload: any) {
  if (payload?.object !== "instagram" || !Array.isArray(payload.entry)) return;
  await processInstagramCommentWebhook(payload);
  const db = await getDb();
  const events = db.collection("instagram_dm_events");
  await events.createIndex({ messageId: 1 }, { unique: true, sparse: true });
  const accounts = db.collection("instagram_automation_accounts");
  const rules = db.collection("instagram_dm_automations");

  for (const entry of payload.entry) {
    const igUserId = typeof entry?.id === "string" ? entry.id : "";
    if (!igUserId || !Array.isArray(entry.messaging)) continue;
    for (const event of entry.messaging) {
      const message = event?.message;
      const senderId = typeof event?.sender?.id === "string" ? event.sender.id : "";
      const messageId = typeof message?.mid === "string" ? message.mid : "";
      const text = typeof message?.text === "string" ? message.text.trim() : "";
      if (!senderId || !messageId || !text || message?.is_echo) continue;

      try {
        await events.insertOne({ messageId, igUserId, status: "processing", createdAt: new Date() });
      } catch (error: any) {
        if (error?.code === 11000) continue;
        throw error;
      }

      try {
        const account: any = await accounts.findOne({ igUserId });
        if (!account) {
          await events.updateOne({ messageId }, { $set: { status: "ignored", reason: "account_not_registered" } });
          continue;
        }
        const normalizedText = text.normalize("NFKC").toLocaleLowerCase();
        const enabledRules = await rules.find({
          igUserId,
          ownerKeyHash: account.ownerKeyHash,
          enabled: true,
          $or: [{ triggerType: "dm" }, { triggerType: { $exists: false } }],
        }).sort({ createdAt: 1 }).toArray();
        const match: any = enabledRules.find((rule: any) => {
          const keyword = rule.normalizedKeyword || String(rule.keyword || "").normalize("NFKC").toLocaleLowerCase();
          if (rule.matchType === "any") return true;
          return rule.matchType === "exact" ? normalizedText === keyword : normalizedText.includes(keyword);
        });
        if (!match) {
          await events.updateOne({ messageId }, { $set: { status: "ignored", reason: "no_keyword_match" } });
          continue;
        }

        await sendInstagramTextReply(account.pageId, decryptToken(account.accessToken), senderId, match.reply);
        await events.updateOne({ messageId }, { $set: { status: "replied", automationId: match._id, repliedAt: new Date() } });
      } catch (error: any) {
        await events.updateOne({ messageId }, { $set: { status: "error", error: String(error?.message || "Auto reply failed").slice(0, 500), failedAt: new Date() } });
        console.error("[instagram-dm] Auto reply failed:", error);
      }
    }
  }
}

async function fetchGraphJson(url: URL) {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error?.message || "Instagram Graph API request failed.");
  return data;
}

async function replyToInstagramComment(commentId: string, token: string, message: string) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${commentId}/replies`);
  const body = new URLSearchParams({ access_token: token, message });
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error?.message || "Instagram comment reply failed.");
}

async function sendPrivateReplyToInstagramComment(igUserId: string, commentId: string, token: string, message: string) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${igUserId}/messages`);
  url.searchParams.set("access_token", token);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { comment_id: commentId }, message: { text: message } }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error?.message || "Instagram private reply failed.");
}

async function processInstagramCommentWebhook(payload: any) {
  const db = await getDb();
  const events = db.collection("instagram_dm_events");
  const accounts = db.collection("instagram_automation_accounts");
  const rules = db.collection("instagram_dm_automations");
  await events.createIndex({ messageId: 1 }, { unique: true, sparse: true });

  for (const entry of payload.entry) {
    const igUserId = String(entry?.id || "");
    if (!igUserId || !Array.isArray(entry?.changes)) continue;
    const account: any = await accounts.findOne({ igUserId });
    if (!account) continue;
    const token = decryptToken(account.accessToken);
    const enabledRules = await rules.find({
      igUserId,
      ownerKeyHash: account.ownerKeyHash,
      triggerType: "reel_comment",
      enabled: true,
    }).sort({ createdAt: 1 }).toArray();
    if (!enabledRules.length) continue;

    for (const change of entry.changes) {
      if (change?.field !== "comments") continue;
      const comment = change.value || {};
      const commentId = String(comment.id || "");
      const text = String(comment.text || "").trim();
      if (!commentId || !text || String(comment.from?.id || "") === igUserId) continue;
      try {
        await events.insertOne({ messageId: `comment:${commentId}`, igUserId, status: "processing", createdAt: new Date() });
      } catch (error: any) {
        if (error?.code === 11000) continue;
        throw error;
      }

      let stage = "public_comment_reply";
      let matchedAutomationId: any;
      try {
        const normalizedText = text.normalize("NFKC").toLocaleLowerCase();
        const matchesRule = (rule: any) => {
          const keyword = rule.normalizedKeyword || String(rule.keyword || "").normalize("NFKC").toLocaleLowerCase();
          if (rule.matchType === "any") return true;
          return rule.matchType === "exact" ? normalizedText === keyword : normalizedText.includes(keyword);
        };
        const match: any = enabledRules.find((rule: any) => rule.matchType === "any") || enabledRules.find(matchesRule);
        if (!match) {
          await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "ignored", reason: "no_keyword_match" } });
          continue;
        }
        matchedAutomationId = match._id;
        await replyToInstagramComment(commentId, token, match.reply);
        await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "public_replied", automationId: match._id, publicRepliedAt: new Date() } });
        let dmRepliedAt: Date | undefined;
        if (typeof match.dmReply === "string" && match.dmReply.trim()) {
          stage = "private_dm_reply";
          await sendPrivateReplyToInstagramComment(igUserId, commentId, token, match.dmReply.trim());
          dmRepliedAt = new Date();
        }
        await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "replied", automationId: match._id, repliedAt: new Date(), ...(dmRepliedAt ? { dmRepliedAt } : {}) } });
      } catch (error: any) {
        const message = String(error?.message || "Instagram comment automation failed").slice(0, 500);
        await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: stage === "private_dm_reply" ? "private_reply_error" : "error", ...(matchedAutomationId ? { automationId: matchedAutomationId } : {}), failedStage: stage, error: message, failedAt: new Date(), ...(stage === "private_dm_reply" ? { privateReplyAttempts: 1, nextRetryAt: new Date(Date.now() + 5 * 60 * 1000) } : {}) } });
        console.error(`[instagram-comments] ${stage} failed for comment ${commentId}:`, error);
      }
    }
  }
}

export async function processRecentInstagramReelComments() {
  const db = await getDb();
  const accounts = await db.collection("instagram_automation_accounts").find({}).toArray();
  const rules = db.collection("instagram_dm_automations");
  const cursors = db.collection("instagram_reel_comment_cursors");
  const events = db.collection("instagram_dm_events");
  await events.createIndex({ messageId: 1 }, { unique: true, sparse: true });
  const results: Array<{ igUserId: string; processed: number; privateReplyFailures?: number; errors?: Array<{ stage: string; message: string }>; error?: string }> = [];

  for (const account of accounts as any[]) {
    const cursor = await cursors.findOne({ igUserId: account.igUserId });
    if (!cursor) {
      await cursors.insertOne({ igUserId: account.igUserId, lastScannedAt: new Date(), createdAt: new Date() });
      results.push({ igUserId: account.igUserId, processed: 0 });
      continue;
    }

    const lastScannedAt = new Date(cursor.lastScannedAt);
    let processed = 0;
    let privateReplyFailures = 0;
    const errors: Array<{ stage: string; message: string }> = [];
    try {
      const token = decryptToken(account.accessToken);
      const failedPrivateReplies = await events.find({
        igUserId: account.igUserId,
        status: "private_reply_error",
        privateReplyAttempts: { $lt: 3 },
        nextRetryAt: { $lte: new Date() },
      }).limit(10).toArray();
      for (const failedEvent of failedPrivateReplies as any[]) {
        const rule = failedEvent.automationId
          ? await rules.findOne({ _id: failedEvent.automationId, igUserId: account.igUserId, ownerKeyHash: account.ownerKeyHash, triggerType: "reel_comment", enabled: true })
          : null;
        const failedCommentId = String(failedEvent.messageId || "").replace(/^comment:/, "");
        if (!rule?.dmReply || !failedCommentId) continue;
        try {
          await sendPrivateReplyToInstagramComment(account.igUserId, failedCommentId, token, String(rule.dmReply).trim());
          await events.updateOne({ _id: failedEvent._id }, { $set: { status: "replied", dmRepliedAt: new Date(), updatedAt: new Date() }, $unset: { error: "", nextRetryAt: "" } });
          processed += 1;
        } catch (error: any) {
          const message = String(error?.message || "Private DM retry failed").slice(0, 500);
          await events.updateOne({ _id: failedEvent._id }, { $inc: { privateReplyAttempts: 1 }, $set: { error: message, failedAt: new Date(), nextRetryAt: new Date(Date.now() + 5 * 60 * 1000) } });
          privateReplyFailures += 1;
          if (errors.length < 5) errors.push({ stage: "private_dm_retry", message });
        }
      }
      const mediaUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${account.igUserId}/media`);
      mediaUrl.searchParams.set("fields", "id,media_type,media_product_type,timestamp");
      mediaUrl.searchParams.set("limit", "100");
      mediaUrl.searchParams.set("access_token", token);
      const mediaData = await fetchGraphJson(mediaUrl);
      const commentableMedia = (mediaData.data || []).filter((media: any) =>
        media.media_product_type === "REELS" || ["IMAGE", "VIDEO", "CAROUSEL_ALBUM"].includes(media.media_type),
      ).slice(0, 50);
      const enabledRules = await rules.find({
        igUserId: account.igUserId,
        ownerKeyHash: account.ownerKeyHash,
        triggerType: "reel_comment",
        enabled: true,
      }).sort({ createdAt: 1 }).toArray();

      for (const media of commentableMedia) {
        const commentsUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${media.id}/comments`);
        commentsUrl.searchParams.set("fields", "id,text,timestamp,from{id,username}");
        commentsUrl.searchParams.set("limit", "100");
        commentsUrl.searchParams.set("access_token", token);
        let nextCommentsUrl: URL | null = commentsUrl;
        while (nextCommentsUrl) {
          const commentsData = await fetchGraphJson(nextCommentsUrl);
          for (const comment of commentsData.data || []) {
          const commentId = String(comment.id || "");
          const text = String(comment.text || "").trim();
          const createdAt = comment.timestamp ? new Date(comment.timestamp) : new Date(0);
          if (!commentId || !text || Number.isNaN(createdAt.getTime()) || createdAt <= lastScannedAt) continue;
          if (String(comment.from?.id || "") === String(account.igUserId)) continue;

          let stage = "public_comment_reply";
          let matchedAutomationId: any;
          try {
            await events.insertOne({ messageId: `comment:${commentId}`, igUserId: account.igUserId, status: "processing", createdAt: new Date() });
          } catch (error: any) {
            if (error?.code === 11000) continue;
            throw error;
          }

          try {
            const normalizedText = text.normalize("NFKC").toLocaleLowerCase();
            const matchesRule = (rule: any) => {
              const keyword = rule.normalizedKeyword || String(rule.keyword || "").normalize("NFKC").toLocaleLowerCase();
              if (rule.matchType === "any") return true;
              return rule.matchType === "exact" ? normalizedText === keyword : normalizedText.includes(keyword);
            };
            const match: any = enabledRules.find((rule: any) => rule.matchType === "any")
              || enabledRules.find((rule: any) => matchesRule(rule));
            if (!match) {
              await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "ignored", reason: "no_keyword_match" } });
              continue;
            }
            matchedAutomationId = match._id;
            await replyToInstagramComment(commentId, token, match.reply);
            await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "public_replied", automationId: match._id, publicRepliedAt: new Date() } });
            let dmRepliedAt: Date | undefined;
            if (typeof match.dmReply === "string" && match.dmReply.trim()) {
              stage = "private_dm_reply";
              await sendPrivateReplyToInstagramComment(account.igUserId, commentId, token, match.dmReply.trim());
              dmRepliedAt = new Date();
            }
            await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: "replied", automationId: match._id, repliedAt: new Date(), ...(dmRepliedAt ? { dmRepliedAt } : {}) } });
            processed += 1;
          } catch (error: any) {
            const message = String(error?.message || "Comment reply failed").slice(0, 500);
            await events.updateOne({ messageId: `comment:${commentId}` }, { $set: { status: stage === "private_dm_reply" ? "private_reply_error" : "error", ...(matchedAutomationId ? { automationId: matchedAutomationId } : {}), failedStage: stage, error: message, failedAt: new Date(), ...(stage === "private_dm_reply" ? { privateReplyAttempts: 1, nextRetryAt: new Date(Date.now() + 5 * 60 * 1000) } : {}) } });
            if (stage === "private_dm_reply") privateReplyFailures += 1;
            if (errors.length < 5) errors.push({ stage, message });
            console.error(`[instagram-comments] ${stage} failed for comment ${commentId}:`, error);
          }
          }
          nextCommentsUrl = commentsData.paging?.next ? new URL(commentsData.paging.next) : null;
          if ((commentsData.data || []).some((comment: any) => comment.timestamp && new Date(comment.timestamp) <= lastScannedAt)) {
            nextCommentsUrl = null;
          }
        }
      }

      await cursors.updateOne({ igUserId: account.igUserId }, { $set: { lastScannedAt: new Date(), updatedAt: new Date() } });
      results.push({ igUserId: account.igUserId, processed, privateReplyFailures, ...(errors.length ? { errors } : {}) });
    } catch (error: any) {
      console.error("[instagram-comments] Reel comment scan failed:", error);
      results.push({ igUserId: account.igUserId, processed, error: String(error?.message || "Scan failed") });
    }
  }

  return results;
}
