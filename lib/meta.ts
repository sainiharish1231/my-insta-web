import { isFacebookPageAutoPostEnabled } from "@/lib/facebook-page-preferences";

export async function generateHashtags(caption: string): Promise<string[]> {
  const commonHashtags = [
    "#instagood",
    "#photooftheday",
    "#beautiful",
    "#happy",
    "#love",
    "#instadaily",
    "#followme",
    "#trending",
    "#viral",
    "#explore",
  ];

  // Extract existing hashtags from caption
  const existingHashtags = caption.match(/#\w+/g) || [];

  // Suggest hashtags based on keywords in caption
  const words = caption.toLowerCase().split(/\s+/);
  const suggestedHashtags = words
    .filter((word) => word.length > 3 && !word.startsWith("#"))
    .slice(0, 5)
    .map((word) => `#${word.replace(/[^a-z0-9]/g, "")}`);

  return [
    ...new Set([...existingHashtags, ...suggestedHashtags, ...commonHashtags]),
  ].slice(0, 30);
}

export function generateSmartCaption({
  title,
  description,
  keywords = [],
}: {
  title?: string;
  description?: string;
  keywords?: string[];
}) {
  const cleanTitle = title?.trim() || "Fresh upload";
  const cleanDescription =
    description?.trim() || "Built for reach, retention, and clean engagement.";
  const tagLine =
    keywords.length > 0
      ? keywords
          .map((keyword) => `#${keyword.replace(/^#/, "").trim()}`)
          .join(" ")
      : "#trending #viral #explore";

  return `${cleanTitle}\n\n${cleanDescription}\n\nSave this and share your take below.\n\n${tagLine}`;
}

const INSTAGRAM_SCHEDULE_MIN_LEAD_MS = 20 * 60 * 1000;
const INSTAGRAM_SCHEDULE_MAX_LEAD_MS = 75 * 24 * 60 * 60 * 1000;

function getUnixTimestampSeconds(value?: string | number | Date | null) {
  if (!value) {
    return null;
  }

  const dateValue =
    value instanceof Date
      ? value
      : typeof value === "number"
        ? new Date(value > 10_000_000_000 ? value : value * 1000)
        : new Date(value);

  const time = dateValue.getTime();
  if (!Number.isFinite(time)) {
    return null;
  }

  return Math.floor(time / 1000);
}

export function getInstagramScheduleValidationError(
  value?: string | number | Date | null,
) {
  const timestamp = getUnixTimestampSeconds(value);
  if (!timestamp) {
    return "Instagram schedule time valid nahi hai.";
  }

  const now = Date.now();
  const scheduledMs = timestamp * 1000;
  if (scheduledMs - now < INSTAGRAM_SCHEDULE_MIN_LEAD_MS) {
    return "Instagram schedule minimum 20 minute future me hona chahiye.";
  }

  if (scheduledMs - now > INSTAGRAM_SCHEDULE_MAX_LEAD_MS) {
    return "Instagram schedule maximum 75 days future tak allowed hai.";
  }

  return null;
}

export async function createMedia({
  igUserId,
  token,
  mediaUrl,
  caption,
  isReel,
  locationId,
  coverUrl,
  publishTime,
}: any) {
  console.log("[v0] Creating media container with URL:", mediaUrl);

  const body: any = {
    media_type: isReel ? "REELS" : "IMAGE",
    caption,
    access_token: token,
  };

  if (isReel) {
    body.video_url = mediaUrl;
    body.share_to_feed = true;
    if (coverUrl) {
      body.cover_url = coverUrl;
    }
  } else {
    body.image_url = mediaUrl;
  }

  if (locationId) {
    body.location_id = locationId;
  }

  if (publishTime) {
    const scheduleError = getInstagramScheduleValidationError(publishTime);
    if (scheduleError) {
      throw new Error(scheduleError);
    }

    body.publish_time = getUnixTimestampSeconds(publishTime);
  }

  const res = await fetch(
    `https://graph.facebook.com/v21.0/${igUserId}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );

  const data = await res.json();
  console.log("[v0] Instagram API response:", data);

  if (data.error) {
    const errorMsg = data.error.message || "Unknown error";
    const errorCode = data.error.code || "";
    console.error("[v0] Instagram API error:", data.error);
    throw new Error(`Media creation failed (${errorCode}): ${errorMsg}`);
  }

  if (!data.id) {
    throw new Error("Media creation failed: No container ID returned");
  }

  console.log("[v0] Media container created successfully:", data.id);
  return data.id;
}

export async function publishFacebookPageVideo({
  pageId,
  token,
  mediaUrl,
  caption,
  scheduledPublishAt,
}: {
  pageId?: string;
  token?: string;
  mediaUrl: string;
  caption?: string;
  scheduledPublishAt?: string | number | Date | null;
}) {
  if (!pageId) {
    throw new Error("Connected Facebook Page ID missing hai.");
  }

  if (!token) {
    throw new Error("Facebook Page token missing hai.");
  }

  const body = new URLSearchParams({
    file_url: mediaUrl,
    description: caption || "",
    access_token: token,
    published: scheduledPublishAt ? "false" : "true",
  });

  if (scheduledPublishAt) {
    const timestamp = getUnixTimestampSeconds(scheduledPublishAt);
    if (!timestamp) {
      throw new Error("Facebook Page schedule time valid nahi hai.");
    }

    body.set("scheduled_publish_time", String(timestamp));
  }

  const res = await fetch(
    `https://graph-video.facebook.com/v27.0/${pageId}/videos`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
  );

  const data: any = await res.json().catch(() => ({}));
  if (data.error) {
    const errorMsg = data.error.message || "Unknown error";
    const errorCode = data.error.code || "";
    throw new Error(`Facebook Page video failed (${errorCode}): ${errorMsg}`);
  }

  if (!res.ok || !data.id) {
    throw new Error(data?.error?.message || `Facebook Page video upload failed (${res.status}).`);
  }

  return data;
}

export async function publishFacebookPageText({
  pageId,
  token,
  message,
  scheduledPublishAt,
}: {
  pageId?: string;
  token?: string;
  message: string;
  scheduledPublishAt?: string | number | Date | null;
}) {
  if (!pageId) {
    throw new Error("Connected Facebook Page ID missing hai.");
  }

  if (!token) {
    throw new Error("Facebook Page token missing hai.");
  }

  const body: any = {
    message,
    access_token: token,
  };

  if (scheduledPublishAt) {
    const timestamp = getUnixTimestampSeconds(scheduledPublishAt);
    if (!timestamp) {
      throw new Error("Facebook Page schedule time valid nahi hai.");
    }

    body.published = false;
    body.scheduled_publish_time = timestamp;
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${pageId}/feed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (data.error) {
    const errorMsg = data.error.message || "Unknown error";
    const errorCode = data.error.code || "";
    throw new Error(`Facebook Page text failed (${errorCode}): ${errorMsg}`);
  }

  if (!res.ok || !data.id) {
    throw new Error("Facebook Page text post failed.");
  }

  return data;
}

export async function publishInstagramAndFacebookReel({
  igUserId,
  token,
  pageId,
  mediaUrl,
  caption,
  coverUrl,
  publishTime,
  facebookMediaUrl,
}: {
  igUserId: string;
  token?: string;
  pageId?: string;
  mediaUrl: string;
  caption: string;
  coverUrl?: string;
  publishTime?: string | number | Date | null;
  facebookMediaUrl?: string;
}) {
  if (!token) {
    throw new Error("Instagram token missing hai.");
  }

  const creationId = await createMedia({
    igUserId,
    token,
    mediaUrl,
    caption,
    isReel: true,
    coverUrl,
    publishTime,
  });

  let facebookError: string | null = null;
  const instagramPromise = publishMedia({
    igUserId,
    token,
    creationId,
  });
  const facebookPromise = pageId && isFacebookPageAutoPostEnabled(pageId, igUserId)
    ? publishFacebookPageVideo({
        pageId,
        token,
        mediaUrl: facebookMediaUrl || mediaUrl,
        caption,
        scheduledPublishAt: publishTime,
      })
        .then(() => null)
        .catch((error: any) => {
          const message =
            error?.message || "Facebook Page video upload failed.";
          console.warn("[v0] Connected Facebook Page publish failed:", error);
          return message;
        })
    : Promise.resolve(null);

  const [instagram, resolvedFacebookError] = await Promise.all([
    instagramPromise,
    facebookPromise,
  ]);
  facebookError = resolvedFacebookError;

  return {
    creationId,
    instagram,
    facebookError,
  };
}

export async function publishMedia({ igUserId, token, creationId }: any) {
  await waitForMediaReady(creationId, token);

  const res = await fetch(
    `https://graph.facebook.com/v21.0/${igUserId}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creation_id: creationId,
        access_token: token,
      }),
    },
  );

  const data = await res.json();

  if (data.error) {
    const errorMsg = data.error.message || "Unknown error";
    throw new Error(`Publishing failed: ${errorMsg}`);
  }

  return data;
}

export async function checkMediaStatus(
  containerId: string,
  token: string,
): Promise<{ statusCode: string; status: string }> {
  const res = await fetch(
    `https://graph.facebook.com/v21.0/${containerId}?fields=status_code,status&access_token=${token}`,
  );
  const data = await res.json();

  if (data.error) {
    throw new Error(`Status check failed: ${data.error.message}`);
  }

  return {
    statusCode: data.status_code || "UNKNOWN",
    status:
      (typeof data.status === "string" && data.status) ||
      data.status?.message ||
      data.status?.description ||
      "",
  };
}

export async function waitForMediaReady(
  containerId: string,
  token: string,
  maxAttempts = 240,
): Promise<void> {
  console.log("[v0] Waiting for media to be ready...");

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { statusCode, status } = await checkMediaStatus(containerId, token);
    console.log(
      `[v0] Media status (attempt ${attempt + 1}/${maxAttempts}):`,
      statusCode,
      status,
    );

    if (statusCode === "FINISHED") {
      console.log("[v0] Media is ready for publishing!");
      return;
    }

    if (statusCode === "ERROR") {
      throw new Error(
        status ||
          "Instagram could not process this video. Phone-recorded .mov/.hevc videos often need conversion to H.264 MP4.",
      );
    }

    if (statusCode === "EXPIRED") {
      throw new Error(
        "Media container has expired. Please try uploading again.",
      );
    }

    // Wait 5 seconds before next check (large videos can take longer to process)
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }

  throw new Error("Media processing timed out. Please try again later.");
}

export async function getMediaList(igUserId: string, token: string) {
  const res = await fetch(
    `https://graph.facebook.com/v24.0/${igUserId}/media?fields=id,caption,media_type,media_product_type,media_url,thumbnail_url,timestamp,like_count,comments_count&access_token=${token}`,
  );

  const data = await res.json();

  if (data.error) {
    throw new Error(data.error.message || "Failed to fetch media list");
  }

  return data.data || [];
}

export interface FacebookPageProfile {
  id: string;
  name?: string;
  picture_url?: string;
}

export interface FacebookPageVideo {
  id: string;
  description?: string;
  message?: string;
  created_time?: string;
  permalink_url?: string;
  thumbnail_url?: string;
  views?: number;
  likes?: number;
  comments?: number;
}

async function getFacebookGraphJson(path: string, token: string) {
  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(
    `https://graph.facebook.com/v24.0/${path}${separator}access_token=${encodeURIComponent(token)}`,
  );
  const data = await response.json();

  if (data?.error) {
    throw new Error(data.error.message || "Facebook Graph API request failed.");
  }

  if (!response.ok) {
    throw new Error("Facebook Graph API request failed.");
  }

  return data;
}

export async function getFacebookPageProfile(
  pageId: string,
  token: string,
): Promise<FacebookPageProfile> {
  if (!pageId || !token) {
    throw new Error("Facebook Page ID or token missing hai.");
  }

  let data;
  try {
    data = await getFacebookGraphJson(
      `${pageId}?fields=id,name,picture{url}`,
      token,
    );
  } catch (error) {
    console.warn("[v0] Facebook Page picture unavailable, retrying profile:", error);
    data = await getFacebookGraphJson(`${pageId}?fields=id,name`, token);
  }

  return {
    id: data.id || pageId,
    name: typeof data.name === "string" ? data.name : undefined,
    picture_url:
      typeof data.picture?.data?.url === "string"
        ? data.picture.data.url
        : undefined,
  };
}

function getFacebookSummaryCount(value: unknown) {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const summary = (value as { summary?: { total_count?: unknown } }).summary;
  return getNumericMetricValue(summary?.total_count);
}

function getFacebookThumbnail(video: any) {
  if (typeof video?.picture === "string") {
    return video.picture;
  }

  const thumbnails = Array.isArray(video?.thumbnails?.data)
    ? video.thumbnails.data
    : [];
  return thumbnails.find((item: any) => typeof item?.uri === "string")?.uri;
}

export async function getFacebookPageLatestVideo(
  pageId: string,
  token: string,
): Promise<FacebookPageVideo | null> {
  if (!pageId || !token) {
    throw new Error("Facebook Page ID or token missing hai.");
  }

  const fullFields =
    "id,description,message,created_time,permalink_url,picture,thumbnails,views";
  let data;

  try {
    data = await getFacebookGraphJson(
      `${pageId}/videos?fields=${encodeURIComponent(fullFields)}&limit=10`,
      token,
    );
  } catch (error) {
    // Some Page tokens/API versions do not expose the views field on the edge.
    // Retry the list without it so the latest video can still be displayed.
    console.warn("[v0] Facebook video views field unavailable, retrying list:", error);
    const basicFields =
      "id,description,message,created_time,permalink_url,picture,thumbnails";
    try {
      data = await getFacebookGraphJson(
        `${pageId}/videos?fields=${encodeURIComponent(basicFields)}&limit=10`,
        token,
      );
    } catch (basicError) {
      console.warn(
        "[v0] Facebook video metadata fields unavailable, retrying minimal list:",
        basicError,
      );
      data = await getFacebookGraphJson(
        `${pageId}/videos?fields=id,created_time&limit=10`,
        token,
      );
    }
  }

  const videos = Array.isArray(data?.data) ? data.data : [];
  if (videos.length === 0) {
    return null;
  }

  const latest = [...videos].sort(
    (a, b) =>
      new Date(b.created_time || 0).getTime() -
      new Date(a.created_time || 0).getTime(),
  )[0];

  let details = latest;
  try {
    details = await getFacebookGraphJson(
      `${latest.id}?fields=views,likes.limit(0).summary(true),comments.limit(0).summary(true)`,
      token,
    );
  } catch (error) {
    console.warn("[v0] Facebook latest video detail metrics unavailable:", error);
  }

  return {
    id: latest.id,
    description:
      typeof latest.description === "string" ? latest.description : undefined,
    message: typeof latest.message === "string" ? latest.message : undefined,
    created_time:
      typeof latest.created_time === "string" ? latest.created_time : undefined,
    permalink_url:
      typeof latest.permalink_url === "string"
        ? latest.permalink_url
        : undefined,
    thumbnail_url: getFacebookThumbnail(latest),
    views: getNumericMetricValue(details?.views),
    likes: getFacebookSummaryCount(details?.likes),
    comments: getFacebookSummaryCount(details?.comments),
  };
}

function getCloudinaryConfig() {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName) {
    throw new Error(
      "Cloudinary is not configured. Add NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME to continue.",
    );
  }

  return { cloudName, uploadPreset };
}

export function buildInstagramReadyCloudinaryVideoUrl(publicId: string) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

  if (!cloudName || !publicId) {
    return "";
  }

  const encodedPublicId = publicId
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  return `https://res.cloudinary.com/${cloudName}/video/upload/f_mp4,vc_h264:high,ac_aac,af_48000,q_auto:best,c_limit,w_1080,h_1920,so_0/${encodedPublicId}.mp4`;
}

export function buildCloudinaryVideoDownloadUrl(publicId: string) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

  if (!cloudName || !publicId) {
    return "";
  }

  const encodedPublicId = publicId
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  return `https://res.cloudinary.com/${cloudName}/video/upload/fl_attachment/${encodedPublicId}.mp4`;
}

function getCloudinaryResourceType(file: File): "image" | "video" | "raw" {
  if (file.type.startsWith("video/")) {
    return "video";
  }

  if (file.type.startsWith("image/")) {
    return "image";
  }

  return "raw";
}

async function requestCloudinarySignature(
  params: Record<string, string | number>,
) {
  const response = await fetch("/api/cloudinary/sign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Cloudinary signed upload is not configured.");
  }

  if (!data.apiKey || !data.signature || !data.timestamp) {
    throw new Error("Cloudinary signature response is incomplete.");
  }

  return {
    apiKey: String(data.apiKey),
    signature: String(data.signature),
    timestamp: String(data.timestamp),
  };
}

async function parseCloudinaryUploadResponse(
  response: Response,
  resourceType: string,
  errorPrefix: string,
) {
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`${errorPrefix}: ${errorText}`);
  }

  const data = await response.json();

  if (!data.secure_url || !data.public_id) {
    throw new Error(
      "Cloudinary upload succeeded but response metadata was incomplete",
    );
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id,
    resourceType: data.resource_type || resourceType,
    bytes: typeof data.bytes === "number" ? data.bytes : undefined,
    duration: typeof data.duration === "number" ? data.duration : undefined,
    width: typeof data.width === "number" ? data.width : undefined,
    height: typeof data.height === "number" ? data.height : undefined,
    frameRate:
      typeof data.frame_rate === "number" ? data.frame_rate : undefined,
  };
}

export interface CloudinaryMediaAsset {
  secureUrl: string;
  publicId: string;
  resourceType: string;
  bytes?: number;
  duration?: number;
  width?: number;
  height?: number;
  frameRate?: number;
}

async function uploadToSignedCloudinary({
  cloudName,
  file,
  mediaUrl,
  resourceType,
  folder,
}: {
  cloudName: string;
  file?: File;
  mediaUrl?: string;
  resourceType: "image" | "video" | "raw" | "auto";
  folder?: string;
}) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signatureParams: Record<string, string | number> = { timestamp };

  if (folder) {
    signatureParams.folder = folder;
  }

  const signedParams = await requestCloudinarySignature(signatureParams);
  const formData = new FormData();
  formData.append("file", file || mediaUrl || "");

  if (folder) {
    formData.append("folder", folder);
  }

  formData.append("timestamp", signedParams.timestamp);
  formData.append("api_key", signedParams.apiKey);
  formData.append("signature", signedParams.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
    {
      method: "POST",
      body: formData,
    },
  );

  return parseCloudinaryUploadResponse(
    response,
    resourceType,
    mediaUrl
      ? "Cloudinary signed remote upload failed"
      : "Cloudinary signed upload failed",
  );
}

async function uploadToUnsignedCloudinary({
  cloudName,
  uploadPreset,
  file,
  mediaUrl,
  resourceType,
  folder,
}: {
  cloudName: string;
  uploadPreset?: string;
  file?: File;
  mediaUrl?: string;
  resourceType: "image" | "video" | "raw" | "auto";
  folder?: string;
}) {
  if (!uploadPreset) {
    throw new Error(
      "Cloudinary unsigned upload preset is not configured. Add NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET or configure CLOUDINARY_API_KEY/CLOUDINARY_API_SECRET for signed uploads.",
    );
  }

  const formData = new FormData();
  formData.append("file", file || mediaUrl || "");
  formData.append("upload_preset", uploadPreset);

  if (folder) {
    formData.append("folder", folder);
  }

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
    {
      method: "POST",
      body: formData,
    },
  );

  return parseCloudinaryUploadResponse(
    response,
    resourceType,
    mediaUrl ? "Cloudinary remote upload failed" : "Cloudinary upload failed",
  );
}

function isSignedCloudinarySetupError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);

  return /signed upload is not configured|signature response is incomplete|CLOUDINARY_API_KEY|CLOUDINARY_API_SECRET/i.test(
    message,
  );
}

export async function uploadMediaAssetToCloudinary(
  file: File,
  options?: { folder?: string },
): Promise<CloudinaryMediaAsset> {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  const resourceType = getCloudinaryResourceType(file);

  try {
    return await uploadToSignedCloudinary({
      cloudName,
      file,
      resourceType,
      folder: options?.folder,
    });
  } catch (signedError) {
    if (!isSignedCloudinarySetupError(signedError)) {
      throw signedError;
    }

    console.warn(
      "[v0] Signed Cloudinary upload failed, falling back to unsigned preset:",
      signedError,
    );
  }

  return uploadToUnsignedCloudinary({
    cloudName,
    uploadPreset,
    file,
    resourceType,
    folder: options?.folder,
  });
}

export async function uploadRemoteMediaToCloudinary(
  mediaUrl: string,
  options?: {
    folder?: string;
    resourceType?: "image" | "video" | "raw" | "auto";
  },
): Promise<CloudinaryMediaAsset> {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  const resourceType = options?.resourceType || "auto";

  try {
    return await uploadToSignedCloudinary({
      cloudName,
      mediaUrl,
      resourceType,
      folder: options?.folder,
    });
  } catch (signedError) {
    if (!isSignedCloudinarySetupError(signedError)) {
      throw signedError;
    }

    console.warn(
      "[v0] Signed Cloudinary remote upload failed, falling back to unsigned preset:",
      signedError,
    );
  }

  return uploadToUnsignedCloudinary({
    cloudName,
    uploadPreset,
    mediaUrl,
    resourceType,
    folder: options?.folder,
  });
}

export async function uploadMediaToCloudinary(file: File): Promise<string> {
  const asset = await uploadMediaAssetToCloudinary(file);
  return asset.secureUrl;
}

type MediaInsightMetric = number | "N/A";

type MediaInsightsResult = {
  engagement: MediaInsightMetric;
  impressions: MediaInsightMetric;
  reach: MediaInsightMetric;
  saved: MediaInsightMetric;
  video_views: MediaInsightMetric;
  views: MediaInsightMetric;
  likes: MediaInsightMetric;
  comments: MediaInsightMetric;
};

function getUnavailableMediaInsights(): MediaInsightsResult {
  return {
    engagement: "N/A",
    impressions: "N/A",
    reach: "N/A",
    saved: "N/A",
    video_views: "N/A",
    views: "N/A",
    likes: "N/A",
    comments: "N/A",
  };
}

function getNumericMetricValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return undefined;
}

function parseInsightsMetrics(
  metrics: Array<{ name?: string; values?: Array<{ value?: unknown }> }> = [],
) {
  const parsed: Record<string, number> = {};

  for (const metric of metrics) {
    if (!metric?.name) {
      continue;
    }

    const value = getNumericMetricValue(metric.values?.[0]?.value);
    if (typeof value === "number") {
      parsed[metric.name] = value;
    }
  }

  return parsed;
}

function isInstagramVideoMedia(mediaType: string) {
  return mediaType === "VIDEO" || mediaType === "REELS";
}

async function fetchMediaInsightMetricValue(
  mediaId: string,
  token: string,
  metric: string,
): Promise<number | undefined> {
  const res = await fetch(
    `https://graph.facebook.com/v24.0/${mediaId}/insights?metric=${metric}&access_token=${token}`,
  );
  const data = await res.json();

  if (data.error) {
    console.log(`[Insights] ${metric} metric error:`, data.error);
    return undefined;
  }

  return getNumericMetricValue(data.data?.[0]?.values?.[0]?.value);
}

export async function getMediaInsights(
  mediaId: string,
  token: string,
  mediaType: string,
): Promise<MediaInsightsResult> {
  try {
    const emptyInsights = getUnavailableMediaInsights();
    let fallbackLikes: number | undefined;
    let fallbackComments: number | undefined;
    let fallbackViews: number | undefined;
    const isVideo = isInstagramVideoMedia(mediaType);

    const [engagementValue, reachValue, savedValue, viewsValue, playsValue] =
      await Promise.all([
        fetchMediaInsightMetricValue(mediaId, token, "engagement"),
        fetchMediaInsightMetricValue(mediaId, token, "reach"),
        fetchMediaInsightMetricValue(mediaId, token, "saved"),
        fetchMediaInsightMetricValue(mediaId, token, "views"),
        isVideo
          ? fetchMediaInsightMetricValue(mediaId, token, "plays")
          : Promise.resolve(undefined),
      ]);

    const mediaRes = await fetch(
      `https://graph.facebook.com/v24.0/${mediaId}?fields=play_count,like_count,comments_count&access_token=${token}`,
    );
    const mediaData = await mediaRes.json();

    if (mediaData.error) {
      console.log("[Insights] Media fallback error:", mediaData.error);
    } else {
      fallbackLikes = getNumericMetricValue(mediaData.like_count);
      fallbackComments = getNumericMetricValue(mediaData.comments_count);
      fallbackViews = getNumericMetricValue(mediaData.play_count);
    }

    const engagement =
      engagementValue ?? fallbackLikes ?? emptyInsights.engagement;
    const reach = reachValue ?? emptyInsights.reach;
    const saved = savedValue ?? emptyInsights.saved;
    const videoViews =
      playsValue ??
      viewsValue ??
      fallbackViews ??
      emptyInsights.video_views;
    const views =
      playsValue ??
      viewsValue ??
      fallbackViews ??
      reachValue ??
      emptyInsights.views;

    return {
      engagement,
      impressions: viewsValue ?? emptyInsights.impressions,
      reach,
      saved,
      video_views: videoViews,
      views,
      likes: fallbackLikes ?? engagement,
      comments: fallbackComments ?? emptyInsights.comments,
    };
  } catch (err) {
    console.error("[Insights] Failed to fetch insights:", err);
    return getUnavailableMediaInsights();
  }
}

export async function getMediaComments(mediaId: string, token: string) {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${mediaId}/comments?fields=id,text,username,timestamp&access_token=${token}`,
    );

    const data = await res.json();

    if (data.error) {
      console.error("Comments error:", data.error);
      return [];
    }

    return data.data || [];
  } catch (err) {
    console.error("Failed to fetch comments:", err);
    return [];
  }
}

export async function replyToComment(
  commentId: string,
  message: string,
  token: string,
) {
  const res = await fetch(
    `https://graph.facebook.com/v21.0/${commentId}/replies`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        access_token: token,
      }),
    },
  );

  const data = await res.json();

  if (data.error) {
    throw new Error(data.error.message || "Failed to reply to comment");
  }

  return data;
}
