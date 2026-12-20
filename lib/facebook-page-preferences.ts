const DISCONNECTED_PAGES_KEY = "facebook_disconnected_page_ids";

export function getDisconnectedFacebookPageIds() {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(localStorage.getItem(DISCONNECTED_PAGES_KEY) || "[]");
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function setFacebookPageDisconnected(pageId: string, disconnected: boolean) {
  if (typeof window === "undefined") return;
  const ids = new Set(getDisconnectedFacebookPageIds());
  if (disconnected) ids.add(pageId);
  else ids.delete(pageId);
  localStorage.setItem(DISCONNECTED_PAGES_KEY, JSON.stringify([...ids]));
}

export function isFacebookPageAutoPostEnabled(pageId?: string, instagramAccountId?: string) {
  if (!pageId) return false;
  if (typeof window === "undefined") return true;

  const disconnected = new Set(getDisconnectedFacebookPageIds());
  if (disconnected.has(pageId)) return false;

  const primaryInstagramId = localStorage.getItem("primary_ig_account_id") || "";
  if (instagramAccountId && instagramAccountId === primaryInstagramId) return false;

  try {
    const accounts = JSON.parse(localStorage.getItem("ig_accounts") || "[]");
    const primaryPageId = Array.isArray(accounts)
      ? accounts.find((account) => account?.id === primaryInstagramId)?.pageId
      : "";
    return !primaryPageId || pageId !== primaryPageId;
  } catch {
    return true;
  }
}
