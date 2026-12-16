"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Facebook, Loader2, Save, Sparkles } from "lucide-react";
import { getInstagramOwnerKey } from "@/lib/instagram-scheduler-client";

interface ConnectedInstagramAccount {
  id: string;
  username: string;
  pageId?: string;
}

export default function FacebookCommentAiPage() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<ConnectedInstagramAccount[]>([]);
  const [pageIds, setPageIds] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [instructions, setInstructions] = useState("Reply in friendly, natural Hinglish. Keep it helpful and concise.");
  const [privateReply, setPrivateReply] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const pages = useMemo(() => Array.from(new Map(accounts.filter((account) => account.pageId).map((account) => [account.pageId!, account])).values()), [accounts]);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("ig_accounts") || "[]");
      setAccounts(Array.isArray(stored) ? stored : []);
    } catch {
      setAccounts([]);
    }
    void fetch("/api/facebook/comment-ai", { headers: { "x-instagram-owner-key": getInstagramOwnerKey(true) }, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Settings load nahi hui.");
        if (data.settings) {
          setEnabled(Boolean(data.settings.enabled));
          setPageIds(Array.isArray(data.settings.pageIds) ? data.settings.pageIds : []);
          setInstructions(data.settings.instructions || "");
          setPrivateReply(data.settings.privateReply || "");
        }
      })
      .catch((error) => setMessage(error.message));
  }, []);

  const save = async () => {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/facebook/comment-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-instagram-owner-key": getInstagramOwnerKey(true) },
        body: JSON.stringify({ enabled, pageIds, instructions, privateReply }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Settings save nahi hui.");
      setMessage(enabled ? "AI comment replies ON hain. Page webhook subscription save ho gayi." : "AI comment replies OFF hain.");
      if (data.settings?.warnings?.length) setMessage(data.settings.warnings.join(" "));
    } catch (error: any) {
      setMessage(error?.message || "Settings save nahi hui.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-white sm:px-8">
      <div className="mx-auto max-w-3xl">
        <button onClick={() => router.push("/dashboard")} className="mb-6 inline-flex items-center gap-2 text-sm text-white/60 hover:text-white"><ArrowLeft className="h-4 w-4" />Dashboard</button>
        <section className="rounded-3xl border border-blue-400/20 bg-slate-900/70 p-6 sm:p-8">
          <div className="flex items-center gap-3"><Facebook className="h-8 w-8 text-blue-300" /><div><p className="text-xs uppercase tracking-[0.2em] text-blue-200/70">Facebook Page comments</p><h1 className="text-2xl font-semibold">Muse Spark AI replies</h1></div></div>
          <p className="mt-4 text-sm leading-6 text-white/60">New Facebook Page post comments par webhook se AI public reply banega. Neeche private reply bharo to isi comment par ek Messenger DM bhi jayega. Sensitive ya unclear comment ko AI skip karega.</p>
          <label className="mt-6 flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 p-4"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span className="font-medium">Automatic replies ON</span></label>
          <div className="mt-5 space-y-3">
            <p className="text-sm font-medium">Facebook Pages</p>
            {pages.length ? pages.map((account) => <label key={account.pageId} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 p-4 text-sm"><input type="checkbox" checked={pageIds.includes(account.pageId!)} onChange={(event) => setPageIds((current) => event.target.checked ? [...new Set([...current, account.pageId!])] : current.filter((id) => id !== account.pageId))} /><span>Page linked to @{account.username} <span className="text-white/40">({account.pageId})</span></span></label>) : <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm text-amber-100/80">Linked Facebook Page nahi mili. Facebook/Instagram account reconnect karo.</p>}
          </div>
          <label className="mt-5 block text-sm font-medium">Reply style / instructions<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} maxLength={1000} rows={4} className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm outline-none focus:border-blue-400/50" placeholder="Friendly Hinglish, short replies..." /></label>
          <label className="mt-5 block text-sm font-medium">Private Messenger reply (optional)<textarea value={privateReply} onChange={(event) => setPrivateReply(event.target.value)} maxLength={1000} rows={3} className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm outline-none focus:border-blue-400/50" placeholder="Thanks for your comment! Here's more information..." /><span className="mt-1 block text-xs text-white/40">A matching new comment gets one private message, subject to Meta’s messaging window and permissions.</span></label>
          <button onClick={() => void save()} disabled={saving} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save Facebook reply settings</button>
          {message && <p className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-white/75">{message}</p>}
        </section>
        <aside className="mt-5 rounded-2xl border border-violet-400/15 bg-violet-400/5 p-5 text-sm text-white/65"><p className="flex items-center gap-2 font-semibold text-violet-200"><Sparkles className="h-4 w-4" />One-time Meta setup required</p><p className="mt-2">Server me MODEL_API_KEY add karo, Meta Developer app me Page webhook ka `feed` field enable karo aur app ko required Page permissions ka Advanced Access/App Review dilao. Steps: FACEBOOK_COMMENT_AI_SETUP.md</p></aside>
      </div>
    </main>
  );
}
