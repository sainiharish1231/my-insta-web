"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Loader2, MessageCircle, RefreshCw, Send, UserPlus } from "lucide-react";
import { getInstagramOwnerKey } from "@/lib/instagram-scheduler-client";

interface PageOption { id: string; name: string }
interface CommentRow { id: string; pageId: string; pageName: string; commenterName: string; commentText: string; replyText: string; status: string; error: string; createdAt?: string; repliedAt?: string }
interface InviteRow { id: string; pageId: string; pageName: string; inviteeName: string; inviteeProfileUrl: string; inviteSentAt?: string; note: string }

function formatDate(value?: string) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

export default function FacebookActivityPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"comments" | "invites">("comments");
  const [pages, setPages] = useState<PageOption[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pageId, setPageId] = useState("");
  const [inviteeName, setInviteeName] = useState("");
  const [inviteeProfileUrl, setInviteeProfileUrl] = useState("");
  const [note, setNote] = useState("");

  const loadActivity = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/facebook/comment-ai/activity", { headers: { "x-instagram-owner-key": getInstagramOwnerKey(true) }, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Facebook activity load nahi hui.");
      setPages(Array.isArray(data.pages) ? data.pages : []);
      setComments(Array.isArray(data.comments) ? data.comments : []);
      setInvites(Array.isArray(data.invites) ? data.invites : []);
      if (!pageId && data.pages?.length) setPageId(data.pages[0].id);
    } catch (loadError: any) {
      setError(loadError?.message || "Facebook activity load nahi hui.");
    } finally {
      setLoading(false);
    }
  }, [pageId]);

  useEffect(() => { void loadActivity(); }, [loadActivity]);

  const saveInviteLog = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/facebook/comment-ai/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-instagram-owner-key": getInstagramOwnerKey(true) },
        body: JSON.stringify({ pageId, inviteeName, inviteeProfileUrl, note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Invite log save nahi hua.");
      setInvites((current) => [data.invite, ...current]);
      setInviteeName("");
      setInviteeProfileUrl("");
      setNote("");
      setNotice("Manual invite record save hua. Facebook par invite bhejne ki confirmation app verify nahi karti.");
    } catch (saveError: any) {
      setError(saveError?.message || "Invite log save nahi hua.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-white sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <button onClick={() => router.push("/dashboard")} className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white"><ArrowLeft className="h-4 w-4" />Dashboard</button>
          <button onClick={() => void loadActivity()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-white/70 hover:bg-white/5 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</button>
        </div>
        <header className="mb-6">
          <p className="text-xs uppercase tracking-[0.2em] text-blue-200/65">Facebook Page records</p>
          <h1 className="mt-1 text-3xl font-semibold">Comment replies & follow invites</h1>
          <p className="mt-2 text-sm text-white/55">AI comment replies are collected from the webhook activity. Follow invites sent in Meta Business Suite can be logged manually here.</p>
        </header>

        <div className="mb-5 flex gap-2 rounded-2xl border border-white/10 bg-slate-900/60 p-2">
          <button onClick={() => setTab("comments")} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm ${tab === "comments" ? "bg-blue-600 text-white" : "text-white/55 hover:bg-white/5"}`}><MessageCircle className="h-4 w-4" />Comment replies ({comments.length})</button>
          <button onClick={() => setTab("invites")} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm ${tab === "invites" ? "bg-blue-600 text-white" : "text-white/55 hover:bg-white/5"}`}><UserPlus className="h-4 w-4" />Invite log ({invites.length})</button>
        </div>

        {error && <p className="mb-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {notice && <p className="mb-4 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-sm text-emerald-200">{notice}</p>}

        {tab === "comments" ? (
          <section className="space-y-3">
            {loading && <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-8 text-center text-white/60"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading comment activity…</div>}
            {!loading && !comments.length && <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-8 text-center text-sm text-white/55">Abhi comment activity nahi hai. Pehle Facebook AI Replies page par automation enable karke ek test comment karo.</div>}
            {comments.map((row) => (
              <article key={row.id} className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><p className="font-medium">{row.commenterName}</p><p className="mt-1 text-xs text-white/40">{row.pageName} · {formatDate(row.createdAt)}</p></div>
                  <span className={`rounded-full px-2.5 py-1 text-xs ${row.status === "replied" ? "bg-emerald-400/10 text-emerald-200" : row.status === "error" ? "bg-red-400/10 text-red-200" : "bg-amber-400/10 text-amber-200"}`}>{row.status}</span>
                </div>
                <p className="mt-4 whitespace-pre-wrap text-sm text-white/75">{row.commentText || `Comment ID: ${row.commentId}`}</p>
                {row.replyText && <div className="mt-3 rounded-xl border border-blue-400/15 bg-blue-400/5 p-3"><p className="text-[11px] uppercase tracking-wider text-blue-200/65">Page reply {row.repliedAt ? `· ${formatDate(row.repliedAt)}` : ""}</p><p className="mt-1 text-sm text-white/80">{row.replyText}</p></div>}
                {row.error && <p className="mt-3 text-xs text-red-200">{row.error}</p>}
              </article>
            ))}
          </section>
        ) : (
          <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.8fr)]">
            <div className="space-y-3">
              {loading && <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-8 text-center text-white/60"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading invite records…</div>}
              {!loading && !invites.length && <div className="rounded-2xl border border-white/10 bg-slate-900/50 p-8 text-center text-sm text-white/55">Abhi koi manual invite record nahi hai.</div>}
              {invites.map((row) => <article key={row.id} className="rounded-2xl border border-white/10 bg-slate-900/60 p-5"><div className="flex items-start justify-between gap-3"><div><p className="font-medium">{row.inviteeName || "Facebook user"}</p><p className="mt-1 text-xs text-white/40">{row.pageName} · {formatDate(row.inviteSentAt)}</p></div><span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-xs text-amber-100">Manual log</span></div>{row.inviteeProfileUrl && <a href={row.inviteeProfileUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-blue-200 hover:underline">Open profile <ExternalLink className="h-3 w-3" /></a>}{row.note && <p className="mt-2 text-sm text-white/60">{row.note}</p>}</article>)}
            </div>
            <form onSubmit={(event) => void saveInviteLog(event)} className="h-fit rounded-2xl border border-white/10 bg-slate-900/60 p-5">
              <h2 className="font-semibold">Log an invite you sent</h2>
              <p className="mt-2 text-xs leading-5 text-white/45">Facebook Business Suite se invite bhejne ke baad yahan record add karo. Is app se invite send nahi hota.</p>
              <label className="mt-4 block text-xs text-white/60">Facebook Page<select value={pageId} onChange={(event) => setPageId(event.target.value)} required className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2.5 text-sm text-white">{pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}</select></label>
              <label className="mt-3 block text-xs text-white/60">Person name<input value={inviteeName} onChange={(event) => setInviteeName(event.target.value)} maxLength={160} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2.5 text-sm text-white" placeholder="Name shown in Facebook" /></label>
              <label className="mt-3 block text-xs text-white/60">Facebook profile URL (optional)<input value={inviteeProfileUrl} onChange={(event) => setInviteeProfileUrl(event.target.value)} maxLength={500} type="url" className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2.5 text-sm text-white" placeholder="https://www.facebook.com/..." /></label>
              <label className="mt-3 block text-xs text-white/60">Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 p-2.5 text-sm text-white" placeholder="Post or invite context" /></label>
              <button type="submit" disabled={saving || !pages.length} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2.5 text-sm font-semibold disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Save invite record</button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
