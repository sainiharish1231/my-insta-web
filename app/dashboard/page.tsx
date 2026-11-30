"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useCallback } from "react";
import {
  Instagram,
  Facebook,
  Youtube,
  Upload,
  LogOut,
  BarChart2,
  MessageCircle,
  Settings,
  Plus,
  ChevronDown,
  Check,
  Users,
  X,
  Clock,
  FolderOpen,
  Scissors,
  Bot,
  ImagePlus,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  getFacebookPageLatestVideo,
  getFacebookPageProfile,
  getMediaList,
  getMediaInsights,
} from "@/lib/meta";
import {
  fetchInstagramAccountsFromFacebook,
  mergeInstagramAccounts,
  persistInstagramAccounts,
  readStoredInstagramAccounts,
} from "@/lib/instagram-accounts";
import {
  getUpcomingScheduledPosts,
  processDueScheduledPosts,
} from "@/lib/scheduled-posts";
import {
  deleteInstagramScheduledPost,
  listInstagramScheduledPosts,
} from "@/lib/instagram-scheduler-client";
import { stopLocalAutomationForAccount } from "@/lib/local-automation-cleanup";
import { disconnectSocialAccount } from "@/lib/social-disconnect";
import { VideoSplitterView } from "@/components/video-splitter-view"; // added VideoSplitterView import

interface InstagramProfile {
  username: string;
  followers_count?: number;
  follows_count?: number;
  media_count?: number;
  profile_picture_url?: string;
}

interface InstagramAccount {
  id: string;
  username: string;
  profile_picture_url?: string;
  followers_count?: number;
  platform: "instagram";
  token?: string;
  pageId?: string;
}

interface YouTubeAccount {
  id: string;
  name: string;
  thumbnail?: string;
  subscriberCount?: string;
  accessToken: string;
  refreshToken: string;
  platform: "youtube";
}

interface FacebookPageAccount {
  id: string;
  name: string;
  picture_url?: string;
  lastVideoTitle?: string;
  lastVideoViews?: number | string;
  lastVideoPublishedAt?: string;
  error?: string;
}

type SocialAccount = InstagramAccount | YouTubeAccount;

interface MediaInsights {
  totalLikes: number;
  totalViews: number;
  totalReach: number;
  engagementRate: number;
}

export default function Dashboard() {
  const router = useRouter();
  const [profile, setProfile] = useState<InstagramProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [instagramAccounts, setInstagramAccounts] = useState<
    InstagramAccount[]
  >([]);
  const [youtubeAccounts, setYoutubeAccounts] = useState<YouTubeAccount[]>([]);
  const [facebookPages, setFacebookPages] = useState<FacebookPageAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "instagram" | "youtube">(
    "all"
  );
  const [insights, setInsights] = useState<MediaInsights>({
    totalLikes: 0,
    totalViews: 0,
    totalReach: 0,
    engagementRate: 0,
  });
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [scheduledPosts, setScheduledPosts] = useState<any[]>([]);
  const [showScheduled, setShowScheduled] = useState(false);
  const [showVideoSplitter, setShowVideoSplitter] = useState(false); // added state for splitter
  const [lastVideoViews, setLastVideoViews] = useState<Record<string, number>>({}); // Track views for each account

  const loadFacebookPages = useCallback(async (accounts: InstagramAccount[]) => {
    const pageSources = Array.from(
      new Map(
        accounts
          .filter((account) => account.pageId)
          .map((account) => [account.pageId as string, account]),
      ).values(),
    );

    const pages = await Promise.all(
      pageSources.map(async (account): Promise<FacebookPageAccount> => {
        const pageId = account.pageId as string;
        if (!account.token) {
          return {
            id: pageId,
            name: "Facebook Page",
            error: "Page token missing. Reconnect this account.",
          };
        }

        try {
          const [profile, latestVideo] = await Promise.all([
            getFacebookPageProfile(pageId, account.token),
            getFacebookPageLatestVideo(pageId, account.token),
          ]);

          return {
            id: pageId,
            name: profile.name || "Facebook Page",
            picture_url: profile.picture_url,
            lastVideoTitle:
              latestVideo?.description ||
              latestVideo?.message ||
              (latestVideo ? "Latest Facebook Video" : "No videos found"),
            lastVideoViews: latestVideo?.views ?? "N/A",
            lastVideoPublishedAt: latestVideo?.created_time,
          };
        } catch (pageError: any) {
          return {
            id: pageId,
            name: "Facebook Page",
            error:
              pageError?.message || "Could not load Facebook Page analytics.",
          };
        }
      }),
    );

    setFacebookPages(pages);
  }, []);

  const loadInstagramAccounts = useCallback(async (token: string) => {
    try {
      const applyDefaultSelection = (accounts: InstagramAccount[]) => {
        if (accounts.length === 0) {
          return;
        }

        const storedId = localStorage.getItem("ig_user_id");
        if (storedId && accounts.some((account) => account.id === storedId)) {
          setSelectedAccounts((prev) => [...new Set([...prev, storedId])]);
          return;
        }

        setSelectedAccounts((prev) => [
          ...new Set([...prev, accounts[0].id]),
        ]);
        localStorage.setItem("ig_user_id", accounts[0].id);
      };

      const storedAccounts = readStoredInstagramAccounts(localStorage).map(
        (account) => ({
          ...account,
          platform: "instagram" as const,
        })
      );

      if (storedAccounts.length > 0) {
        setInstagramAccounts(storedAccounts);
        applyDefaultSelection(storedAccounts);
        void loadFacebookPages(storedAccounts);
      }

      const syncedAccounts = await fetchInstagramAccountsFromFacebook(token);
      const mergedAccounts = mergeInstagramAccounts(
        storedAccounts,
        syncedAccounts
      ).map((account) => ({
        ...account,
        platform: "instagram" as const,
      }));

      if (mergedAccounts.length === 0) {
        return;
      }

      persistInstagramAccounts(
        mergedAccounts.map(({ platform, ...account }) => account),
        localStorage
      );
      setInstagramAccounts(mergedAccounts);
      applyDefaultSelection(mergedAccounts);
      void loadFacebookPages(mergedAccounts);
    } catch (err) {
      console.error("[v0] Error loading Instagram accounts:", err);
    }
  }, [loadFacebookPages]);

  const loadYouTubeAccounts = useCallback(() => {
    const stored = localStorage.getItem("youtube_accounts");
    if (stored) {
      const accounts = JSON.parse(stored).map((a: any) => ({
        ...a,
        platform: "youtube",
      }));
      setYoutubeAccounts(accounts);
    }
  }, []);

  const loadProfile = useCallback(async (token: string, igUserId: string) => {
    try {
      const storedAccounts = localStorage.getItem("ig_accounts");
      let accountToken = token;

      if (storedAccounts) {
        const accounts = JSON.parse(storedAccounts);
        const account = accounts.find((a: any) => a.id === igUserId);
        if (account && account.token) {
          accountToken = account.token;
        }
      }

      const res = await fetch(
        `https://graph.facebook.com/v21.0/${igUserId}?fields=username,followers_count,follows_count,media_count,profile_picture_url&access_token=${accountToken}`
      );
      const data = await res.json();

      if (data.username) {
        setProfile(data);
      }
      setLoading(false);
    } catch (err) {
      console.error("[v0] Error fetching profile:", err);
      setLoading(false);
    }
  }, []);

  const loadInsights = useCallback(
    async (token: string, igUserId: string) => {
      setLoadingInsights(true);
      try {
        const storedAccounts = localStorage.getItem("ig_accounts");
        let accountToken = token;

        if (storedAccounts) {
          const accounts = JSON.parse(storedAccounts);
          const account = accounts.find((a: any) => a.id === igUserId);
          if (account && account.token) {
            accountToken = account.token;
          }
        }

        const mediaList = await getMediaList(igUserId, accountToken);

        let totalLikes = 0;
        let totalViews = 0;
        let totalReach = 0;
        let mediaWithInsights = 0;
        let lastVideoViewCount = 0;

        const recentMedia = mediaList.slice(0, 10);

        // Get the last video's views
        if (recentMedia.length > 0) {
          try {
            const lastMediaInsights = await getMediaInsights(
              recentMedia[0].id,
              accountToken,
              recentMedia[0].media_type
            );
            if (lastMediaInsights && lastMediaInsights.views !== "N/A") {
              lastVideoViewCount = Number(lastMediaInsights.views) || 0;
              setLastVideoViews((prev) => ({
                ...prev,
                [igUserId]: lastVideoViewCount,
              }));
            }
          } catch (e) {
            console.log("Could not get insights for last media:", recentMedia[0].id);
          }
        }

        for (const media of recentMedia) {
          try {
            const mediaInsights = await getMediaInsights(
              media.id,
              accountToken,
              media.media_type
            );
            if (mediaInsights && mediaInsights.engagement !== "N/A") {
              totalLikes += Number(mediaInsights.engagement) || 0;
              totalViews += Number(mediaInsights.views) || 0;
              totalReach += Number(mediaInsights.reach) || 0;
              mediaWithInsights++;
            }
          } catch (e) {
            console.log("Could not get insights for media:", media.id);
          }
        }

        const followers = profile?.followers_count || 1;
        const engagementRate =
          mediaWithInsights > 0
            ? (totalLikes / mediaWithInsights / followers) * 100
            : 0;

        setInsights({
          totalLikes,
          totalViews,
          totalReach,
          engagementRate: Math.round(engagementRate * 100) / 100,
        });
      } catch (err) {
        console.error("[v0] Error loading insights:", err);
      } finally {
        setLoadingInsights(false);
      }
    },
    [profile?.followers_count]
  );

  useEffect(() => {
    const token = localStorage.getItem("fb_access_token");
    const igUserId = localStorage.getItem("ig_user_id");

    loadYouTubeAccounts();

    if (token && igUserId) {
      loadProfile(token, igUserId);
      loadInstagramAccounts(token);
    } else {
      // Check if we have YouTube accounts
      const ytAccounts = localStorage.getItem("youtube_accounts");
      if (ytAccounts && JSON.parse(ytAccounts).length > 0) {
        setLoading(false);
      } else {
        router.push("/");
      }
    }

    let isProcessingScheduledPosts = false;
    const loadScheduledPosts = () => {
      const localPosts = getUpcomingScheduledPosts();
      setScheduledPosts(localPosts);
      void listInstagramScheduledPosts()
        .then((jobs) => {
          const serverPosts = jobs.map((job: any) => ({
            ...job,
            source: "server",
            contentType: "REEL",
            accounts: [{ id: job.igUserId, username: job.username, platform: "instagram" }],
          }));
          setScheduledPosts([...serverPosts, ...localPosts]);
        })
        .catch((error) => {
          console.warn("[scheduler] Could not refresh server schedule list:", error);
        });
    };
    const runScheduledWorker = async () => {
      if (isProcessingScheduledPosts) {
        return;
      }

      isProcessingScheduledPosts = true;
      try {
        await processDueScheduledPosts();
      } catch (error) {
        console.warn("[v0] Scheduled post worker failed:", error);
      } finally {
        isProcessingScheduledPosts = false;
        loadScheduledPosts();
      }
    };

    loadScheduledPosts();
    void runScheduledWorker();

    const intervalId = window.setInterval(runScheduledWorker, 30_000);
    window.addEventListener("focus", runScheduledWorker);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", runScheduledWorker);
    };
  }, [router, loadProfile, loadInstagramAccounts, loadYouTubeAccounts]);

  const handleDeleteScheduledPost = async (postId: string) => {
    const selectedPost = scheduledPosts.find((post) => post.id === postId);
    if (selectedPost?.source === "server") {
      try {
        await deleteInstagramScheduledPost(postId);
        setScheduledPosts((current) => current.filter((post) => post.id !== postId));
      } catch (error: any) {
        console.error("[scheduler] Could not delete scheduled post:", error);
        alert(error?.message || "Scheduled post delete nahi ho paaya.");
      }
      return;
    }
    const posts = JSON.parse(localStorage.getItem("scheduled_posts") || "[]");
    const updated = posts.filter((p: any) => p.id !== postId);
    localStorage.setItem("scheduled_posts", JSON.stringify(updated));
    setScheduledPosts(getUpcomingScheduledPosts());
  };

  const toggleAccountSelection = (accountId: string) => {
    setSelectedAccounts((prev) => {
      if (prev.includes(accountId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== accountId);
      } else {
        return [...prev, accountId];
      }
    });
  };

  const selectAllAccounts = () => {
    setSelectedAccounts(
      [...instagramAccounts, ...youtubeAccounts].map((a) => a.id)
    );
  };

  const handleLogout = () => {
    localStorage.removeItem("fb_access_token");
    localStorage.removeItem("ig_user_id");
    localStorage.removeItem("fb_page_id");
    localStorage.removeItem("ig_accounts");
    localStorage.removeItem("youtube_accounts");
    localStorage.removeItem("selected_accounts");
    router.push("/");
  };

  const handleAddAccount = () => {
    router.push("/");
  };

  const handleAddSplitSegmentsToQueue = (segments: any[]) => {
    const segmentsData = segments.map((segment) => ({
      id: segment.id,
      title: segment.title,
      startTime: segment.startTime,
      endTime: segment.endTime,
      duration: segment.duration,
      blobUrl: URL.createObjectURL(segment.blob!),
      fileName: `${segment.title.replace(/[^a-zA-Z0-9]/g, "_")}.${
        segment.blob?.type?.includes("webm") ? "webm" : "mp4"
      }`,
      size: segment.blob!.size,
    }));

    sessionStorage.setItem(
      "pending_video_segments",
      JSON.stringify(segmentsData)
    );

    // Navigate to bulk upload page
    router.push("/bulk-upload?source=splitter");

    // Close the splitter modal
    setShowVideoSplitter(false);
  };

  const navigateToUpload = (type: string) => {
    localStorage.setItem("selected_accounts", JSON.stringify(selectedAccounts));
    localStorage.setItem(
      "selected_platforms",
      JSON.stringify(
        selectedAccounts
          .map((id) => {
            const ig = instagramAccounts.find((a) => a.id === id);
            const yt = youtubeAccounts.find((a) => a.id === id);
            return ig ? "instagram" : yt ? "youtube" : null;
          })
          .filter(Boolean)
      )
    );
    router.push(`/upload?type=${type}`);
  };

  const selectedIGCount = selectedAccounts.filter((id) =>
    instagramAccounts.some((a) => a.id === id)
  ).length;

  const selectedYTCount = selectedAccounts.filter((id) =>
    youtubeAccounts.some((a) => a.id === id)
  ).length;

  const handleRemoveAccount = async (
    accountId: string,
    platform: "instagram" | "youtube"
  ) => {
    const confirmed = window.confirm(
      "Remove this login from this browser? You can reconnect it anytime."
    );
    if (!confirmed) {
      return;
    }

    try {
      await disconnectSocialAccount(accountId);
    } catch (disconnectError) {
      console.warn(
        "[v0] Server disconnect failed, clearing local session:",
        disconnectError
      );
    }
    stopLocalAutomationForAccount(accountId);

    if (platform === "instagram") {
      const accounts = JSON.parse(localStorage.getItem("ig_accounts") || "[]");
      const updatedAccounts = accounts.filter((a: any) => a.id !== accountId);

      if (updatedAccounts.length > 0) {
        localStorage.setItem("ig_accounts", JSON.stringify(updatedAccounts));
        if (localStorage.getItem("ig_user_id") === accountId) {
          localStorage.setItem("ig_user_id", updatedAccounts[0].id);
        }
        if (localStorage.getItem("primary_ig_account_id") === accountId) {
          localStorage.setItem("primary_ig_account_id", updatedAccounts[0].id);
        }
        setInstagramAccounts(
          updatedAccounts.map((a: any) => ({ ...a, platform: "instagram" }))
        );
        void loadFacebookPages(
          updatedAccounts.map((a: any) => ({
            ...a,
            platform: "instagram" as const,
          })),
        );
      } else {
        localStorage.removeItem("ig_accounts");
        localStorage.removeItem("fb_access_token");
        localStorage.removeItem("ig_user_id");
        localStorage.removeItem("fb_page_id");
        localStorage.removeItem("primary_ig_account_id");
        setInstagramAccounts([]);
        setFacebookPages([]);
      }
    } else {
      const accounts = JSON.parse(
        localStorage.getItem("youtube_accounts") || "[]"
      );
      const updatedAccounts = accounts.filter((a: any) => a.id !== accountId);

      if (updatedAccounts.length > 0) {
        localStorage.setItem(
          "youtube_accounts",
          JSON.stringify(updatedAccounts)
        );
        setYoutubeAccounts(
          updatedAccounts.map((a: any) => ({ ...a, platform: "youtube" }))
        );
      } else {
        localStorage.removeItem("youtube_accounts");
        setYoutubeAccounts([]);
      }
    }

    // Remove from selected accounts
    setSelectedAccounts((prev) => prev.filter((id) => id !== accountId));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-pink-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-white/60">Loading your dashboard...</p>
        </div>
      </div>
    );
  }

  const allAccounts: SocialAccount[] = [
    ...instagramAccounts,
    ...youtubeAccounts,
  ];
  const filteredAccounts =
    activeTab === "all"
      ? allAccounts
      : allAccounts.filter((a) => a.platform === activeTab);

  return (
    <div className="min-h-screen bg-slate-950">
      {/* Header */}
      <header className="bg-slate-900/80 backdrop-blur-xl border-b border-white/10 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-gradient-to-br from-pink-500 via-red-500 to-orange-500 rounded-xl">
                <Upload className="w-5 h-5 text-white" />
              </div>
              <span className="text-xl font-bold text-white">SocialHub</span>
              <span className="px-2 py-0.5 text-[10px] font-semibold bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-full">
                PRO
              </span>
            </div>

            <div className="flex items-center gap-3">
              {/* Notifications */}
              <button className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors relative">
                <BarChart2 className="w-5 h-5" />
                <span className="absolute top-1 right-1 w-2 h-2 bg-pink-500 rounded-full" />
              </button>

              {/* Multi-Account Selector */}
              <div className="relative">
                <button
                  onClick={() => setAccountDropdownOpen(!accountDropdownOpen)}
                  className="flex items-center gap-3 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-xl transition-colors border border-white/10"
                >
                  <div className="flex -space-x-2">
                    {selectedAccounts.slice(0, 3).map((accountId) => {
                      const igAccount = instagramAccounts.find(
                        (a) => a.id === accountId
                      );
                      const ytAccount = youtubeAccounts.find(
                        (a) => a.id === accountId
                      );
                      const account = igAccount || ytAccount;
                      const imgUrl =
                        igAccount?.profile_picture_url || ytAccount?.thumbnail;
                      return (
                        <div key={accountId} className="relative">
                          <img
                            src={
                              imgUrl ||
                              "/placeholder.svg?height=32&width=32&query=user avatar"
                            }
                            alt={igAccount?.username || ytAccount?.name}
                            className="w-8 h-8 rounded-full border-2 border-slate-900 object-cover"
                          />
                          <div
                            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-slate-900 flex items-center justify-center ${
                              igAccount
                                ? "bg-gradient-to-br from-purple-500 to-pink-500"
                                : "bg-red-500"
                            }`}
                          >
                            {igAccount ? (
                              <Instagram className="w-2 h-2 text-white" />
                            ) : (
                              <Youtube className="w-2 h-2 text-white" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {selectedAccounts.length > 3 && (
                      <div className="w-8 h-8 rounded-full border-2 border-slate-900 bg-slate-700 flex items-center justify-center text-xs font-medium text-white">
                        +{selectedAccounts.length - 3}
                      </div>
                    )}
                  </div>
                  <span className="text-sm font-medium text-white/80 hidden sm:block">
                    {selectedAccounts.length} selected
                  </span>
                  <ChevronDown className="w-4 h-4 text-white/50" />
                </button>

                {/* Dropdown */}
                {accountDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-96 bg-slate-900 rounded-2xl shadow-2xl border border-white/10 overflow-hidden z-50">
                    <div className="p-4 border-b border-white/10">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-semibold text-white">
                          Select Accounts
                        </h3>
                        <button
                          onClick={selectAllAccounts}
                          className="text-sm text-pink-400 hover:text-pink-300 font-medium"
                        >
                          Select All
                        </button>
                      </div>
                      {/* Platform Tabs */}
                      <div className="flex gap-2">
                        <button
                          onClick={() => setActiveTab("all")}
                          className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                            activeTab === "all"
                              ? "bg-white/10 text-white"
                              : "text-white/50 hover:text-white"
                          }`}
                        >
                          All ({allAccounts.length})
                        </button>
                        <button
                          onClick={() => setActiveTab("instagram")}
                          className={`px-3 py-1.5 text-sm rounded-lg transition-colors flex items-center gap-1.5 ${
                            activeTab === "instagram"
                              ? "bg-gradient-to-r from-purple-500/20 to-pink-500/20 text-pink-400 border border-pink-500/30"
                              : "text-white/50 hover:text-white"
                          }`}
                        >
                          <Instagram className="w-3.5 h-3.5" />
                          Instagram ({instagramAccounts.length})
                        </button>
                        <button
                          onClick={() => setActiveTab("youtube")}
                          className={`px-3 py-1.5 text-sm rounded-lg transition-colors flex items-center gap-1.5 ${
                            activeTab === "youtube"
                              ? "bg-red-500/20 text-red-400 border border-red-500/30"
                              : "text-white/50 hover:text-white"
                          }`}
                        >
                          <Youtube className="w-3.5 h-3.5" />
                          YouTube ({youtubeAccounts.length})
                        </button>
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      {filteredAccounts.map((account) => {
                        const isIG = account.platform === "instagram";
                        const igAcc = account as InstagramAccount;
                        const ytAcc = account as YouTubeAccount;
                        return (
                          <button
                            key={account.id}
                            onClick={() => toggleAccountSelection(account.id)}
                            className="w-full flex items-center gap-3 p-3 hover:bg-white/5 transition-colors"
                          >
                            <div className="relative">
                              <img
                                src={
                                  isIG
                                    ? igAcc.profile_picture_url ||
                                      "/placeholder.svg?height=40&width=40&query=user avatar"
                                    : ytAcc.thumbnail ||
                                      "/placeholder.svg?height=40&width=40&query=youtube channel"
                                }
                                alt={isIG ? igAcc.username : ytAcc.name}
                                className="w-10 h-10 rounded-full object-cover"
                              />
                              <div
                                className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-slate-900 flex items-center justify-center ${
                                  isIG
                                    ? "bg-gradient-to-br from-purple-500 to-pink-500"
                                    : "bg-red-500"
                                }`}
                              >
                                {isIG ? (
                                  <Instagram className="w-2.5 h-2.5 text-white" />
                                ) : (
                                  <Youtube className="w-2.5 h-2.5 text-white" />
                                )}
                              </div>
                            </div>
                            <div className="flex-1 text-left">
                              <p className="font-medium text-white">
                                {isIG ? `@${igAcc.username}` : ytAcc.name}
                              </p>
                              <p className="text-xs text-white/50">
                                {isIG
                                  ? `${
                                      igAcc.followers_count?.toLocaleString() ||
                                      0
                                    } followers`
                                  : `${Number.parseInt(
                                      ytAcc.subscriberCount || "0"
                                    ).toLocaleString()} subscribers`}
                              </p>
                            </div>
                            <div
                              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
                                selectedAccounts.includes(account.id)
                                  ? "bg-pink-500 border-pink-500"
                                  : "border-white/30"
                              }`}
                            >
                              {selectedAccounts.includes(account.id) && (
                                <Check className="w-4 h-4 text-white" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                      {filteredAccounts.length === 0 && (
                        <div className="p-6 text-center text-white/50">
                          <Users className="w-8 h-8 mx-auto mb-2 text-white/30" />
                          <p>
                            No {activeTab === "all" ? "" : activeTab} accounts
                            found
                          </p>
                        </div>
                      )}
                    </div>
                    {/* Add Account Button */}
                    <div className="p-3 border-t border-white/10">
                      <button
                        onClick={handleAddAccount}
                        className="w-full flex items-center justify-center gap-2 p-3 bg-white/5 hover:bg-white/10 rounded-xl text-sm text-white/70 hover:text-white transition-colors border border-white/10"
                      >
                        <Plus className="w-4 h-4" />
                        <span className="font-medium">Add Another Account</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Settings */}
              <button className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
                <Settings className="w-5 h-5" />
              </button>

              <button
                onClick={handleLogout}
                className="p-2 text-white/60 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Click outside to close dropdown */}
      {accountDropdownOpen && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => setAccountDropdownOpen(false)}
        />
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        {/* Welcome Banner */}
        <div className="bg-gradient-to-r from-pink-500/10 via-purple-500/10 to-orange-500/10 rounded-2xl p-6 mb-8 border border-white/10">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-white mb-2">
                Welcome back{profile ? `, @${profile.username}` : ""}!
              </h1>
              <p className="text-white/50">
                Manage your social media presence across {allAccounts.length}{" "}
                connected account
                {allAccounts.length !== 1 ? "s" : ""}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {selectedIGCount > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-purple-500/20 to-pink-500/20 rounded-xl border border-pink-500/30">
                  <Instagram className="w-4 h-4 text-pink-400" />
                  <span className="text-sm font-medium text-pink-400">
                    {selectedIGCount} Instagram
                  </span>
                </div>
              )}
              {selectedYTCount > 0 && (
                <div className="flex items-center gap-2 px-3 py-2 bg-red-500/20 rounded-xl border border-red-500/30">
                  <Youtube className="w-4 h-4 text-red-400" />
                  <span className="text-sm font-medium text-red-400">
                    {selectedYTCount} YouTube
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2.5 bg-pink-500/20 rounded-xl">
                <Upload className="w-5 h-5 text-pink-400" />
              </div>
              <span className="text-sm text-white/50">Total Engagement</span>
            </div>
            <p className="text-2xl font-bold text-white">
              {insights.totalLikes.toLocaleString()}
            </p>
            <p className="text-xs text-emerald-400 mt-1">
              +12.5% from last week
            </p>
          </div>

          <div className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2.5 bg-purple-500/20 rounded-xl">
                <BarChart2 className="w-5 h-5 text-purple-400" />
              </div>
              <span className="text-sm text-white/50">Total Views</span>
            </div>
            <p className="text-2xl font-bold text-white">
              {insights.totalViews.toLocaleString()}
            </p>
            <p className="text-xs text-emerald-400 mt-1">
              +8.2% from last week
            </p>
          </div>

          <div className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2.5 bg-orange-500/20 rounded-xl">
                <Users className="w-5 h-5 text-orange-400" />
              </div>
              <span className="text-sm text-white/50">Total Reach</span>
            </div>
            <p className="text-2xl font-bold text-white">
              {insights.totalReach.toLocaleString()}
            </p>
            <p className="text-xs text-emerald-400 mt-1">
              +15.3% from last week
            </p>
          </div>

          <div className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2.5 bg-emerald-500/20 rounded-xl">
                <MessageCircle className="w-5 h-5 text-emerald-400" />
              </div>
              <span className="text-sm text-white/50">Engagement Rate</span>
            </div>
            <p className="text-2xl font-bold text-white">
              {insights.engagementRate}%
            </p>
            <p className="text-xs text-emerald-400 mt-1">Above average</p>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-4 mb-8 md:grid-cols-3 xl:grid-cols-6">
          <button
            onClick={() => navigateToUpload("post")}
            className="p-6 bg-gradient-to-br from-purple-500/20 to-pink-500/20 hover:from-purple-500/30 hover:to-pink-500/30 border border-purple-500/30 rounded-2xl transition-all group"
          >
            <Instagram className="w-8 h-8 text-pink-400 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Post</h3>
            <p className="text-xs text-white/50">Create Instagram post</p>
          </button>

          <button
            onClick={() => navigateToUpload("reel")}
            className="p-6 bg-gradient-to-br from-pink-500/20 to-red-500/20 hover:from-pink-500/30 hover:to-red-500/30 border border-pink-500/30 rounded-2xl transition-all group"
          >
            <Instagram className="w-8 h-8 text-red-400 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Reel</h3>
            <p className="text-xs text-white/50">Upload Instagram reel</p>
          </button>

          <button
            onClick={() => navigateToUpload("video")}
            className="p-6 bg-gradient-to-br from-red-500/20 to-orange-500/20 hover:from-red-500/30 hover:to-orange-500/30 border border-red-500/30 rounded-2xl transition-all group"
          >
            <Youtube className="w-8 h-8 text-red-400 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">YouTube</h3>
            <p className="text-xs text-white/50">Upload video</p>
          </button>

          <button
            onClick={() => setShowVideoSplitter(true)}
            className="p-6 bg-gradient-to-br from-rose-500/20 to-orange-500/20 hover:from-rose-500/30 hover:to-orange-500/30 border border-rose-500/30 rounded-2xl transition-all group"
          >
            <Scissors className="w-8 h-8 text-rose-400 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Splitter</h3>
            <p className="text-xs text-white/50">Split long videos</p>
          </button>

          <button
            onClick={() => router.push("/youtube-shorts")}
            className="p-6 bg-gradient-to-br from-red-500/20 to-amber-500/20 hover:from-red-500/30 hover:to-amber-500/30 border border-red-500/30 rounded-2xl transition-all group"
          >
            <Youtube className="w-8 h-8 text-red-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">YT Shorts</h3>
            <p className="text-xs text-white/50">URL se shorts queue banao</p>
          </button>

          <button
            onClick={() => router.push("/bulk-upload")}
            className="p-6 bg-gradient-to-br from-amber-500/20 to-orange-500/20 hover:from-amber-500/30 hover:to-orange-500/30 border border-amber-500/30 rounded-2xl transition-all group"
          >
            <FolderOpen className="w-8 h-8 text-amber-400 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Bulk Upload</h3>
            <p className="text-xs text-white/50">Auto-post multiple videos</p>
          </button>

          <button
            onClick={() => router.push("/content-studio")}
            className="p-6 bg-gradient-to-br from-violet-500/20 to-cyan-500/20 hover:from-violet-500/30 hover:to-cyan-500/30 border border-violet-500/30 rounded-2xl transition-all group"
          >
            <Sparkles className="w-8 h-8 text-violet-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Content Studio</h3>
            <p className="text-xs text-white/50">Source se platform drafts banao</p>
          </button>

          <button
            onClick={() => router.push("/instagram-automation")}
            className="p-6 bg-gradient-to-br from-pink-500/20 to-violet-500/20 hover:from-pink-500/30 hover:to-violet-500/30 border border-pink-500/30 rounded-2xl transition-all group"
          >
            <Zap className="w-8 h-8 text-pink-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Instagram Auto DM</h3>
            <p className="text-xs text-white/50">Keyword-based DM replies</p>
          </button>

          <button
            onClick={() => router.push("/facebook-comment-ai")}
            className="p-6 bg-gradient-to-br from-blue-500/20 to-cyan-500/20 hover:from-blue-500/30 hover:to-cyan-500/30 border border-blue-500/30 rounded-2xl transition-all group"
          >
            <Facebook className="w-8 h-8 text-blue-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Facebook AI Replies</h3>
            <p className="text-xs text-white/50">Muse Spark se Page comments ka reply</p>
          </button>

          <button
            onClick={() => router.push("/facebook-activity")}
            className="p-6 bg-gradient-to-br from-sky-500/20 to-indigo-500/20 hover:from-sky-500/30 hover:to-indigo-500/30 border border-sky-500/30 rounded-2xl transition-all group"
          >
            <MessageCircle className="w-8 h-8 text-sky-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Facebook Activity</h3>
            <p className="text-xs text-white/50">AI replies and invite log</p>
          </button>

          <button
            onClick={() => router.push("/text-auto-maction")}
            className="p-6 bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 hover:from-cyan-500/30 hover:to-emerald-500/30 border border-cyan-500/30 rounded-2xl transition-all group"
          >
            <Bot className="w-8 h-8 text-cyan-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Text Auto</h3>
            <p className="text-xs text-white/50">Hourly AI text drafts</p>
          </button>

          <button
            onClick={() => router.push("/photo-with-text-auto-maction")}
            className="p-6 bg-gradient-to-br from-pink-500/20 to-amber-500/20 hover:from-pink-500/30 hover:to-amber-500/30 border border-pink-500/30 rounded-2xl transition-all group"
          >
            <ImagePlus className="w-8 h-8 text-amber-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Photo Text</h3>
            <p className="text-xs text-white/50">AI image with headline</p>
          </button>

          <button
            onClick={() => router.push("/my-insta-id")}
            className="p-6 bg-gradient-to-br from-fuchsia-500/20 to-pink-500/20 hover:from-fuchsia-500/30 hover:to-pink-500/30 border border-fuchsia-500/30 rounded-2xl transition-all group"
          >
            <Instagram className="w-8 h-8 text-fuchsia-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">My Insta IDs</h3>
            <p className="text-xs text-white/50">View accounts and posts</p>
          </button>

          <button
            onClick={() => router.push("/insta-video-bridge")}
            className="p-6 bg-gradient-to-br from-cyan-500/20 to-blue-500/20 hover:from-cyan-500/30 hover:to-blue-500/30 border border-cyan-500/30 rounded-2xl transition-all group"
          >
            <Youtube className="w-8 h-8 text-cyan-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Video Bridge</h3>
            <p className="text-xs text-white/50">Primary Insta to IG / YT</p>
          </button>

          <button
            onClick={() => router.push("/latest-video-stats")}
            className="p-6 bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 hover:from-emerald-500/30 hover:to-cyan-500/30 border border-emerald-500/30 rounded-2xl transition-all group"
          >
            <BarChart2 className="w-8 h-8 text-emerald-300 mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-white mb-1">Last Video Stats</h3>
            <p className="text-xs text-white/50">Views and likes by account</p>
          </button>
        </div>

        {/* Video Splitter Modal/Section */}
        {showVideoSplitter && (
          <div className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 md:p-8">
            <div className="bg-slate-900 border border-white/10 rounded-3xl w-full max-w-6xl max-h-[90vh] overflow-y-auto relative p-6 md:p-10">
              <button
                onClick={() => setShowVideoSplitter(false)}
                className="absolute top-6 right-6 p-2 text-white/40 hover:text-white hover:bg-white/10 rounded-xl transition-all"
              >
                <X className="w-6 h-6" />
              </button>
              <VideoSplitterView onAddToQueue={handleAddSplitSegmentsToQueue} />
            </div>
          </div>
        )}

        {/* Scheduled Posts Section */}
        {scheduledPosts.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-white">
                  Scheduled Posts
                </h2>
                <span className="px-2 py-1 bg-pink-500/20 text-pink-400 text-xs font-medium rounded-full">
                  {scheduledPosts.length}
                </span>
              </div>
              <button
                onClick={() => setShowScheduled(!showScheduled)}
                className="text-sm text-pink-400 hover:text-pink-300 font-medium"
              >
                {showScheduled ? "Hide" : "Show"}
              </button>
            </div>

            {showScheduled && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {scheduledPosts.map((post) => (
                  <div
                    key={post.id}
                    className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-4 border border-white/10 hover:border-pink-500/30 transition-colors"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-2">
                        {(post.contentType === "POST" ||
                          (post.contentType === "SHORT" &&
                            post.accounts?.some(
                              (account: any) =>
                                account.platform === "instagram",
                            ))) && (
                          <Instagram className="w-4 h-4 text-pink-400" />
                        )}
                        {post.contentType === "REEL" && (
                          <Instagram className="w-4 h-4 text-purple-400" />
                        )}
                        {(post.contentType === "VIDEO" ||
                          (post.contentType === "SHORT" &&
                            !post.accounts?.some(
                              (account: any) =>
                                account.platform === "instagram",
                            ))) && (
                          <Youtube className="w-4 h-4 text-red-400" />
                        )}
                        <span className="text-xs font-medium text-white/60">
                          {post.contentType}
                        </span>
                      </div>
                      <button
                        onClick={() => handleDeleteScheduledPost(post.id)}
                        className="p-1 text-white/40 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-white text-sm mb-2 line-clamp-2">
                      {post.title || post.caption || "No caption"}
                    </p>

                    <div className="flex items-center gap-2 mb-3">
                      <Clock className="w-3 h-3 text-white/40" />
                      <span className="text-xs text-white/50">
                        {new Date(post.scheduledFor).toLocaleString()}
                      </span>
                    </div>

                    {post.source === "server" && (
                      <div className="mb-3">
                        <span className={`rounded-full px-2 py-1 text-[11px] font-medium ${post.status === "published" ? "bg-emerald-500/15 text-emerald-300" : post.status === "error" ? "bg-red-500/15 text-red-300" : "bg-cyan-500/15 text-cyan-300"}`}>
                          {post.status === "processing_media" || post.status === "publishing" ? "Processing" : post.status}
                        </span>
                        {post.error && <p className="mt-2 text-xs text-red-300">{post.error}</p>}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <div className="flex -space-x-2">
                        {post.accounts.slice(0, 3).map((acc: any) => (
                          <div
                            key={acc.id}
                            className="w-6 h-6 rounded-full border-2 border-slate-900 bg-gradient-to-br from-pink-500 to-purple-500 flex items-center justify-center"
                          >
                            {acc.platform === "instagram" ? (
                              <Instagram className="w-3 h-3 text-white" />
                            ) : (
                              <Youtube className="w-3 h-3 text-white" />
                            )}
                          </div>
                        ))}
                      </div>
                      {post.accounts.length > 3 && (
                        <span className="text-xs text-white/40">
                          +{post.accounts.length - 3}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Connected Accounts Overview */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">
              Connected Accounts
            </h2>
            <button
              onClick={handleAddAccount}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-xl text-sm text-white/70 hover:text-white transition-colors border border-white/10"
            >
              <Plus className="w-4 h-4" />
              Add Account
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {instagramAccounts.map((account) => (
              <div
                key={account.id}
                className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10 hover:border-pink-500/30 transition-colors"
              >
                <div className="flex items-center gap-4 mb-4">
                  <div className="relative">
                    <img
                      src={
                        account.profile_picture_url ||
                        "/placeholder.svg?height=56&width=56&query=user avatar"
                      }
                      alt={account.username}
                      className="w-14 h-14 rounded-full object-cover"
                    />
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-gradient-to-br from-purple-500 to-pink-500 rounded-full flex items-center justify-center border-2 border-slate-900">
                      <Instagram className="w-3 h-3 text-white" />
                    </div>
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold text-white">
                      @{account.username}
                    </p>
                    <p className="text-sm text-white/50">Instagram Business</p>
                  </div>
                  <button
                    onClick={() =>
                      void handleRemoveAccount(account.id, "instagram")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-white/45 transition-colors hover:bg-red-500/10 hover:text-red-300"
                    title="Remove account"
                  >
                    <X className="w-4 h-4" />
                    Remove Access
                  </button>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-white/40">Followers</span>
                    <span className="font-semibold text-white">
                      {account.followers_count?.toLocaleString() || 0}
                    </span>
                  </div>
                  {lastVideoViews[account.id] !== undefined && (
                    <div className="pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-white/40">Last Video Views</span>
                        <span className="font-semibold text-pink-400">
                          {lastVideoViews[account.id].toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {youtubeAccounts.map((account) => (
              <div
                key={account.id}
                className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10 hover:border-red-500/30 transition-colors"
              >
                <div className="flex items-center gap-4 mb-4">
                  <div className="relative">
                    <img
                      src={
                        account.thumbnail ||
                        "/placeholder.svg?height=56&width=56&query=youtube channel"
                      }
                      alt={account.name}
                      className="w-14 h-14 rounded-full object-cover"
                    />
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center border-2 border-slate-900">
                      <Youtube className="w-3 h-3 text-white" />
                    </div>
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold text-white">{account.name}</p>
                    <p className="text-sm text-white/50">YouTube Channel</p>
                  </div>
                  <button
                    onClick={() =>
                      void handleRemoveAccount(account.id, "youtube")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-white/45 transition-colors hover:bg-red-500/10 hover:text-red-300"
                    title="Remove account"
                  >
                    <X className="w-4 h-4" />
                    Remove Access
                  </button>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-white/40">Subscribers</span>
                  <span className="font-semibold text-white">
                    {Number.parseInt(
                      account.subscriberCount || "0"
                    ).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
            {facebookPages.map((page) => (
              <div
                key={`facebook-${page.id}`}
                className="bg-slate-900/50 backdrop-blur-sm rounded-2xl p-5 border border-white/10 hover:border-blue-500/30 transition-colors"
              >
                <div className="flex items-center gap-4 mb-4">
                  <div className="relative">
                    <img
                      src={
                        page.picture_url ||
                        "/placeholder.svg?height=56&width=56&query=facebook page"
                      }
                      alt={page.name}
                      className="w-14 h-14 rounded-full object-cover"
                    />
                    <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center border-2 border-slate-900">
                      <Facebook className="w-3 h-3 text-white" />
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-white truncate">
                      {page.name}
                    </p>
                    <p className="text-sm text-white/50">Facebook Page</p>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-white/40">Last Video Views</span>
                    <span className="font-semibold text-blue-400">
                      {typeof page.lastVideoViews === "number"
                        ? page.lastVideoViews.toLocaleString()
                        : page.lastVideoViews || "N/A"}
                    </span>
                  </div>
                  <p className="border-t border-white/10 pt-3 text-xs text-white/45 line-clamp-2">
                    {page.error || page.lastVideoTitle || "No video data"}
                  </p>
                </div>
              </div>
            ))}
            {/* Add Account Card */}
            <button
              onClick={handleAddAccount}
              className="bg-slate-900/30 rounded-2xl p-5 border border-dashed border-white/20 hover:border-white/40 transition-colors flex flex-col items-center justify-center min-h-[160px] group"
            >
              <div className="w-12 h-12 bg-white/5 group-hover:bg-white/10 rounded-full flex items-center justify-center mb-3 transition-colors">
                <Plus className="w-6 h-6 text-white/40 group-hover:text-white/60" />
              </div>
              <p className="text-sm font-medium text-white/40 group-hover:text-white/60 transition-colors">
                Add New Account
              </p>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
