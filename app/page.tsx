"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { Turnstile } from "@marsidev/react-turnstile";

import { Upload } from "tus-js-client";

import { isSupabaseConfigured, resumableUploadEndpoint, supabase, supabaseAnonKey } from "@/lib/supabase";

type ClipStatus = "uploading" | "pending" | "approved" | "rejected";

type ClipRecord = {

  id: string;

  title: string;

  caption: string;

  file_name: string;

  storage_path: string;

  owner_id: string;

  status: ClipStatus;

  created_at: string;

};

type ClipComment = { id: string; user_id: string; username: string; body: string; created_at: string };

type Clip = ClipRecord & { url: string; username: string; like_count: number; liked: boolean; comments: ClipComment[] };

type SelectedVideo = { file: File; url: string };

type View = "feed" | "upload" | "review" | "submissions";

type AuthMode = "signup" | "signin";

const maxFileSize = 50 * 1024 * 1024;

const feedPageSize = 12;

const captchaSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

const captchaRequired = false;

const usernamePattern = /^[a-zA-Z0-9_]{3,20}$/;

function getErrorMessage(error: unknown, fallback: string) {

  if (!error || typeof error !== "object") return fallback;

  const authError = error as { message?: string; code?: string };

  if (authError.code === "anonymous_provider_disabled") return "Use a username and password account to continue.";

  if (authError.code === "captcha_failed" || /captcha/i.test(authError.message ?? "")) {

    return "CAPTCHA verification failed or expired. Complete it again and retry.";

  }

  return authError.message || fallback;

}

function uploadResumable(file: File, storagePath: string, accessToken: string, onProgress: (progress: number) => void) {

  if (!resumableUploadEndpoint || !supabaseAnonKey) {

    return Promise.reject(new Error("Supabase upload settings are missing."));

  }

  const endpoint = resumableUploadEndpoint;

  const apiKey = supabaseAnonKey;

  return new Promise<void>((resolve, reject) => {

    const upload = new Upload(file, {

      endpoint,

      headers: { authorization: `Bearer ${accessToken}`, apikey: apiKey },

      metadata: {

        bucketName: "clips",

        objectName: storagePath,

        contentType: file.type || "video/mp4",

        cacheControl: "3600",

      },

      chunkSize: 6 * 1024 * 1024,

      retryDelays: [0, 3000, 5000, 10000, 20000],

      uploadDataDuringCreation: true,

      removeFingerprintOnSuccess: true,

      onProgress: (bytesSent, bytesTotal) => onProgress(Math.round((bytesSent / bytesTotal) * 100)),

      onError: reject,

      onSuccess: () => resolve(),

    });

    upload.start();

  });

}

async function hydrateClips(records: ClipRecord[], currentUserId: string | null) {

  if (!supabase || records.length === 0) return [];

  const paths = records.map((clip) => clip.storage_path);

  const [signedResult, commentsResult, metricsResult] = await Promise.all([

    supabase.storage.from("clips").createSignedUrls(paths, 86400),

    supabase.from("clip_comments").select("id,clip_id,user_id,body,created_at").in("clip_id", records.map((clip) => clip.id)).order("created_at", { ascending: true }),

    supabase.rpc("get_clip_metrics", { clip_ids: records.map((clip) => clip.id) }),

  ]);

  if (signedResult.error) throw signedResult.error;

  if (commentsResult.error) throw commentsResult.error;

  if (metricsResult.error) throw metricsResult.error;

  const comments = commentsResult.data ?? [];

  const profileIds = [...new Set([...records.map((clip) => clip.owner_id), ...comments.map((comment) => comment.user_id)])];

  const { data: handles, error: handlesError } = await supabase.from("public_usernames").select("id,username").in("id", profileIds);

  if (handlesError) throw handlesError;

  const metricRows = (metricsResult.data ?? []) as Array<{ clip_id: string; like_count: number; liked_by_me: boolean }>;

  const signedByPath = new Map((signedResult.data ?? []).map((item) => [item.path, item.signedUrl]));

  const usernameById = new Map((handles ?? []).map((item) => [item.id, item.username]));

  const metricsById = new Map(metricRows.map((item) => [item.clip_id, item]));

  const commentsByClip = new Map<string, ClipComment[]>();

  for (const comment of comments) {

    const existing = commentsByClip.get(comment.clip_id) ?? [];

    existing.push({

      ...comment,

      username: usernameById.get(comment.user_id) ?? "member",

    });

    commentsByClip.set(comment.clip_id, existing);

  }

  return records.map((clip) => {

    const metrics = metricsById.get(clip.id);

    return {

      ...clip,

      url: signedByPath.get(clip.storage_path) ?? "",

      username: usernameById.get(clip.owner_id) ?? "member",

      like_count: Number(metrics?.like_count ?? 0),

      liked: Boolean(currentUserId && metrics?.liked_by_me),

      comments: commentsByClip.get(clip.id) ?? [],

    } satisfies Clip;

  });

}

function VideoCard({

  clip,

  signedIn,

  onRequireAuth,

  onToggleLike,

  onComment,

}: {

  clip: Clip;

  signedIn: boolean;

  onRequireAuth: () => void;

  onToggleLike: (clip: Clip) => void;

  onComment: (clip: Clip, body: string) => Promise<void>;

}) {

  const videoRef = useRef<HTMLVideoElement>(null);

  const [commentDraft, setCommentDraft] = useState("");

  const [commentsOpen, setCommentsOpen] = useState(false);

  const [submittingComment, setSubmittingComment] = useState(false);

  const [commentError, setCommentError] = useState("");

  const [isPlaying, setIsPlaying] = useState(false);

  const [isMuted, setIsMuted] = useState(true);

  useEffect(() => {

    const video = videoRef.current;

    if (!video) return;

    const observer = new IntersectionObserver(([entry]) => {

      if (entry.isIntersecting) video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));

      else { video.pause(); setIsPlaying(false); }

    }, { threshold: 0.65 });

    observer.observe(video);

    return () => observer.disconnect();

  }, []);

  function togglePlayback() {

    const video = videoRef.current;

    if (!video) return;

    if (video.paused) video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));

    else { video.pause(); setIsPlaying(false); }

  }

  function toggleSound() {

    setIsMuted((muted) => !muted);

  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {

    event.preventDefault();

    if (!signedIn) { onRequireAuth(); return; }

    if (!commentDraft.trim()) return;

    setSubmittingComment(true);

    setCommentError("");

    try {

      await onComment(clip, commentDraft.trim());

      setCommentDraft("");

      setCommentsOpen(true);

    } catch (error) {

      setCommentError(getErrorMessage(error, "Could not post this comment."));

    } finally {

      setSubmittingComment(false);

    }

  }

  return (

    <article className="clip-card">

      <div className="video-frame">

        {clip.url && <video ref={videoRef} src={clip.url} muted={isMuted} loop playsInline preload="metadata" onClick={togglePlayback} />}

        <button className="play-toggle" type="button" onClick={togglePlayback} aria-label={isPlaying ? "Pause video" : "Play video"}>{isPlaying ? "Ⅱ" : "▶"}</button>

        <button className="sound-toggle" type="button" onClick={toggleSound} aria-label={isMuted ? "Turn sound on" : "Mute video"} aria-pressed={!isMuted}>{isMuted ? "♪×" : "♪"}</button>

      </div>

      <div className="clip-info">

        <p className="clip-author">@{clip.username}</p>

        <h2>{clip.title}</h2>

        {clip.caption && <p className="clip-caption">{clip.caption}</p>}

        <div className="clip-actions">

          <button className={`social-action ${clip.liked ? "social-action-active" : ""}`} type="button" onClick={() => signedIn ? onToggleLike(clip) : onRequireAuth()} aria-pressed={clip.liked}>

            <span aria-hidden="true">♥</span> {clip.like_count}

          </button>

          <button className="social-action" type="button" onClick={() => setCommentsOpen((open) => !open)} aria-expanded={commentsOpen}>

            <span aria-hidden="true">▤</span> {clip.comments.length} comments

          </button>

        </div>

        {commentsOpen && (

          <div className="comment-panel">

            <div className="comment-list">

              {clip.comments.length ? clip.comments.map((comment) => (

                <p className="comment-row" key={comment.id}><strong>@{comment.username}</strong> {comment.body}</p>

              )) : <p className="no-comments">No comments yet.</p>}

            </div>

            {signedIn ? (

              <form className="comment-form" onSubmit={submitComment}>

                <input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} placeholder="Add a comment" maxLength={500} aria-label="Add a comment" />

                <button type="submit" disabled={!commentDraft.trim() || submittingComment}>{submittingComment ? "..." : "Post"}</button>

              </form>

            ) : <button className="comment-signin" type="button" onClick={onRequireAuth}>Sign in to comment</button>}

            {commentError && <p className="error-message" role="alert">{commentError}</p>}

          </div>

        )}

      </div>

    </article>

  );

}

function ReviewCard({ clip, onApprove, onReject }: { clip: Clip; onApprove: (clip: Clip) => void; onReject: (clip: Clip) => void }) {

  return (

    <article className="review-item">

      <video src={clip.url} controls playsInline preload="metadata" />

      <div className="review-copy">

        <p className="review-status">PENDING REVIEW <span>·</span> @{clip.username}</p>

        <h2>{clip.title}</h2>

        {clip.caption && <p>{clip.caption}</p>}

        <p className="review-file">{clip.file_name}</p>

        <div className="review-actions">

          <button className="primary-button" type="button" onClick={() => onApprove(clip)}>Approve</button>

          <button className="reject-button" type="button" onClick={() => onReject(clip)}>Reject and delete</button>

        </div>

      </div>

    </article>

  );

}

export default function Home() {

  const [view, setView] = useState<View>("feed");

  const [clips, setClips] = useState<Clip[]>([]);

  const [submissions, setSubmissions] = useState<Clip[]>([]);

  const [reviewQueue, setReviewQueue] = useState<Clip[]>([]);

  const [userId, setUserId] = useState<string | null>(null);

  const [username, setUsername] = useState("");

  const [isAdmin, setIsAdmin] = useState(false);

  const [hasMoreClips, setHasMoreClips] = useState(true);

  const [loadingMoreClips, setLoadingMoreClips] = useState(false);

  const [selectedVideo, setSelectedVideo] = useState<SelectedVideo | null>(null);

  const [title, setTitle] = useState("");

  const [caption, setCaption] = useState("");

  const [error, setError] = useState("");

  const [loading, setLoading] = useState(isSupabaseConfigured);

  const [saving, setSaving] = useState(false);

  const [uploadProgress, setUploadProgress] = useState(0);

  const [uploadStatus, setUploadStatus] = useState("Uploading video");

  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  const [authError, setAuthError] = useState("");

  const [authBusy, setAuthBusy] = useState(false);

  const [captchaToken, setCaptchaToken] = useState("");

  const [captchaRevision, setCaptchaRevision] = useState(0);

  const [notice, setNotice] = useState("");
  const [verificationEmail, setVerificationEmail] = useState("");

  const fileInput = useRef<HTMLInputElement>(null);

  const feedRef = useRef<HTMLDivElement>(null);

  const loadMoreRef = useRef<HTMLDivElement>(null);

  const loadingMoreRef = useRef(false);

  const nextCursorRef = useRef<ClipRecord | null>(null);

  async function loadProfile(id: string) {

    if (!supabase) return;

    const { data, error: profileError } = await supabase.from("user_profiles").select("username,role").eq("id", id).single();

    if (profileError) throw profileError;

    setUsername(data.username);

    setIsAdmin(data.role === "admin");

  }

  const loadFeedPage = useCallback(async (cursor: ClipRecord | null, append: boolean, viewerId: string | null) => {

    if (!supabase) return;

    let query = supabase.from("clips").select("*").eq("status", "approved").order("created_at", { ascending: false }).order("id", { ascending: false });

    if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);

    const { data, error: queryError } = await query.limit(feedPageSize);

    if (queryError) throw queryError;

    const records = data as ClipRecord[];

    const hydrated = await hydrateClips(records, viewerId);

    nextCursorRef.current = records.at(-1) ?? null;

    setHasMoreClips(records.length === feedPageSize);

    setClips((current) => append ? [...current, ...hydrated] : hydrated);

  }, []);

  useEffect(() => {

    if (!supabase) return;

    let active = true;

    async function initialize() {

      try {

        const { data, error: sessionError } = await supabase!.auth.getSession();

        if (sessionError) throw sessionError;

        let session = data.session;

        if (session?.user.is_anonymous) {

          await supabase!.auth.signOut({ scope: "local" });

          session = null;

        }

        let id = session?.user.id ?? null;

        if (id) {

          const { data: userData, error: userError } = await supabase!.auth.getUser();

          if (userError) throw userError;

          if (!userData.user?.email_confirmed_at) {

            await supabase!.auth.signOut({ scope: "local" });

            id = null;

          }

        }

        if (active) setUserId(id);

        if (id) {

          await loadProfile(id);

          await loadFeedPage(null, false, id);

        }

      } catch (loadError) {

        if (active) setError(getErrorMessage(loadError, "Could not load Mo's Spoilerz."));

      } finally {

        if (active) setLoading(false);

      }

    }

    void initialize();

    return () => { active = false; };

  }, [loadFeedPage]);

  // Keep already-loaded feed items in sync when a clip row is deleted in Supabase.

useEffect(() => {

  const client = supabase;

  if (!client) return;

  const channel = client

    .channel("clip-deletions")

    .on(

      "postgres_changes",

      { event: "DELETE", schema: "public", table: "clips" },

      (payload) => {

        const deletedId = (payload.old as { id?: string }).id;

        if (!deletedId) return;

        setClips((current) => current.filter((clip) => clip.id !== deletedId));

        setSubmissions((current) => current.filter((clip) => clip.id !== deletedId));

        setReviewQueue((current) => current.filter((clip) => clip.id !== deletedId));

      },

    )

    .subscribe();

  return () => {

    void client.removeChannel(channel);

  };

}, []);

  useEffect(() => {

    if (!supabase || (view !== "review" && view !== "submissions")) return;

    let active = true;

    void (async () => {

      if (view === "review" && isAdmin) {

        const { data, error: queryError } = await supabase!.from("clips").select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(100);

        if (queryError) throw queryError;

        const queue = await hydrateClips(data as ClipRecord[], userId);

        if (active) setReviewQueue(queue);

      } else if (view === "submissions" && userId) {

        const { data, error: queryError } = await supabase!.from("clips").select("*").eq("owner_id", userId).in("status", ["pending", "rejected"]).order("created_at", { ascending: false }).limit(50);

        if (queryError) throw queryError;

        const ownSubmissions = await hydrateClips(data as ClipRecord[], userId);

        if (active) setSubmissions(ownSubmissions);

      }

    })().catch((loadError: unknown) => { if (active) setError(getErrorMessage(loadError, "Could not load this dashboard.")); });

    return () => { active = false; };

  }, [view, isAdmin, userId]);

  useEffect(() => {

    const sentinel = loadMoreRef.current;

    const feed = feedRef.current;

    if (!sentinel || !feed || !supabase || !hasMoreClips || clips.length === 0 || view !== "feed") return;

    let active = true;

    const observer = new IntersectionObserver(([entry]) => {

      const cursor = nextCursorRef.current;

      if (!entry.isIntersecting || !cursor || loadingMoreRef.current) return;

      loadingMoreRef.current = true;

      setLoadingMoreClips(true);

      void (async () => {

        const { data, error: queryError } = await supabase!

          .from("clips")

          .select("*")

          .eq("status", "approved")

          .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)

          .order("created_at", { ascending: false })

          .order("id", { ascending: false })

          .limit(feedPageSize);

        if (queryError) throw queryError;

        const records = data as ClipRecord[];

        const hydrated = await hydrateClips(records, userId);

        if (!active) return;

        nextCursorRef.current = records.at(-1) ?? null;

        setHasMoreClips(records.length === feedPageSize);

        setClips((current) => [...current, ...hydrated]);

      })()

        .catch((loadError: unknown) => { if (active) setError(getErrorMessage(loadError, "Could not load more videos.")); })

        .finally(() => { loadingMoreRef.current = false; if (active) setLoadingMoreClips(false); });

    }, { root: feed, rootMargin: "1000px 0px" });

    observer.observe(sentinel);

    return () => { active = false; observer.disconnect(); };

  }, [clips.length, hasMoreClips, view, userId]);

  function openAuth(mode: AuthMode) {

    setAuthError("");

    setCaptchaToken("");

    setCaptchaRevision((revision) => revision + 1);

    setAuthMode(mode);

  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {

    event.preventDefault();

    if (!supabase || !authMode) return;

    if (captchaRequired && !captchaSiteKey) {

      setAuthError("Sign-up is disabled until the Cloudflare Turnstile site key is configured.");

      return;

    }

    if (captchaRequired && !captchaToken) {

      setAuthError("Complete the bot check first.");

      return;

    }

    const formData = new FormData(event.currentTarget);

    const email = String(formData.get("email")).trim().toLowerCase();

    const chosenUsername = String(formData.get("username") ?? "").trim().toLowerCase();

    const password = String(formData.get("password"));

    setAuthBusy(true);

    setAuthError("");

    try {

      let authenticatedUserId: string;

      if (authMode === "signup") {

        if (!usernamePattern.test(chosenUsername)) throw new Error("Username must be 3–20 characters using letters, numbers, or underscores.");

        const { data, error: signupError } = await supabase.auth.signUp({

          email,

          password,

          options: {

            data: { username: chosenUsername },

            ...(captchaToken ? { captchaToken } : {}),

            emailRedirectTo: "https://mosspoilerz.com",

          },

        });

        if (signupError) throw signupError;

        if (!data.user) throw new Error("Supabase did not create the account.");

        if (!data.session) {

          setAuthMode(null);

          setVerificationEmail(email);

          return;

        }

        authenticatedUserId = data.user.id;

        setUserId(authenticatedUserId);

        await loadProfile(authenticatedUserId);

        setAuthMode(null);

        setNotice(`Welcome, @${chosenUsername}. Your uploads will be reviewed before they appear publicly.`);

      } else {

        const { data, error: signinError } = await supabase.auth.signInWithPassword({

          email,

          password,

          ...(captchaToken ? { options: { captchaToken } } : {}),

        });

        if (signinError) throw signinError;

        if (!data.user.email_confirmed_at) throw new Error("Verify your email using the link we sent before signing in.");

        authenticatedUserId = data.user.id;

        setUserId(authenticatedUserId);

        await loadProfile(authenticatedUserId);

        setAuthMode(null);

        setNotice("Signed in. Your feed is ready.");

      }

      await loadFeedPage(null, false, authenticatedUserId);

    } catch (authIssue) {

      setAuthError(getErrorMessage(authIssue, "Could not sign in. Check your username and password."));

    } finally {

      setAuthBusy(false);

      setCaptchaToken("");

      setCaptchaRevision((revision) => revision + 1);

    }

  }

  async function signOut() {

    if (!supabase) return;

    const { error: signoutError } = await supabase.auth.signOut({ scope: "local" });

    if (signoutError) { setError(signoutError.message); return; }

    setUserId(null);

    setUsername("");

    setIsAdmin(false);

    setClips([]);

    setSubmissions([]);

    setReviewQueue([]);

    setView("feed");

    setNotice("Signed out. Sign in again to view the members feed.");

  }

  function chooseFile(file?: File) {

    setError("");

    if (!file) return;

    const isVideo = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|ogv)$/i.test(file.name);

    if (!isVideo) { setError("Choose a video file, such as MP4, MOV, or WebM."); return; }

    if (file.size > maxFileSize) { setError("Choose a video smaller than 50 MB."); return; }

    if (selectedVideo) URL.revokeObjectURL(selectedVideo.url);

    setSelectedVideo({ file, url: URL.createObjectURL(file) });

    setTitle((current) => current || file.name.replace(/\.[^.]+$/, ""));

  }

  async function uploadVideo(event: FormEvent<HTMLFormElement>) {

    event.preventDefault();

    if (!selectedVideo || !title.trim() || !userId) return;

    setSaving(true);

    setUploadProgress(0);

    setUploadStatus("Preparing private submission");

    setError("");

    if (!supabase) { setError("Supabase is not configured."); setSaving(false); return; }

    const clipId = crypto.randomUUID();

    const safeFileName = selectedVideo.file.name.replace(/[^\w.-]+/g, "-");

    const storagePath = `${userId}/${clipId}-${safeFileName}`;

    let rowCreated = false;

    try {

      const { error: rowError } = await supabase.from("clips").insert({

        id: clipId,

        title: title.trim(),

        caption: caption.trim(),

        file_name: selectedVideo.file.name,

        storage_path: storagePath,

        owner_id: userId,

        status: "uploading",

      });

      if (rowError) throw rowError;

      rowCreated = true;

      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!sessionData.session) throw new Error("Your session expired. Sign in again and retry.");

      setUploadStatus("Uploading privately");

      await uploadResumable(selectedVideo.file, storagePath, sessionData.session.access_token, setUploadProgress);

      setUploadStatus("Sending to your review queue");

      const { error: submitError } = await supabase.from("clips").update({ status: "pending" }).eq("id", clipId);

      if (submitError) throw submitError;

      URL.revokeObjectURL(selectedVideo.url);

      setSelectedVideo(null);

      setTitle("");

      setCaption("");

      setNotice("Submitted for review. Your video is private until it is approved.");

      setView("submissions");

    } catch (uploadError) {

      if (rowCreated) {

        await supabase.storage.from("clips").remove([storagePath]);

        await supabase.from("clips").delete().eq("id", clipId);

      }

      setError(getErrorMessage(uploadError, "Upload failed. Your clip has not been published."));

    } finally {

      setSaving(false);

      setUploadProgress(0);

      setUploadStatus("Uploading video");

    }

  }

  async function toggleLike(clip: Clip) {

    if (!supabase || !userId) { openAuth("signup"); return; }

    const { error: likeError } = clip.liked

      ? await supabase.from("clip_likes").delete().eq("clip_id", clip.id).eq("user_id", userId)

      : await supabase.from("clip_likes").insert({ clip_id: clip.id, user_id: userId });

    if (likeError) { setError(getErrorMessage(likeError, "Could not update your like.")); return; }

    setClips((current) => current.map((item) => item.id === clip.id

      ? { ...item, liked: !clip.liked, like_count: item.like_count + (clip.liked ? -1 : 1) }

      : item));

  }

  async function postComment(clip: Clip, body: string) {

    if (!supabase || !userId) throw new Error("Sign in to comment.");

    const { error: commentError } = await supabase.from("clip_comments").insert({ clip_id: clip.id, user_id: userId, body });

    if (commentError) throw commentError;

    const { data, error: queryError } = await supabase.from("clip_comments").select("id,clip_id,user_id,body,created_at").eq("clip_id", clip.id).order("created_at", { ascending: true });

    if (queryError) throw queryError;

    const userIds = [...new Set((data ?? []).map((comment) => comment.user_id))];

    const { data: handles, error: handlesError } = await supabase.from("public_usernames").select("id,username").in("id", userIds);

    if (handlesError) throw handlesError;

    const handleMap = new Map((handles ?? []).map((handle) => [handle.id, handle.username]));

    setClips((current) => current.map((item) => item.id === clip.id

      ? { ...item, comments: (data ?? []).map((comment) => ({ ...comment, username: handleMap.get(comment.user_id) ?? "member" })) }

      : item));

  }

  async function moderateClip(clip: Clip, status: "approved" | "rejected") {

    if (!supabase || !isAdmin) return;

    if (status === "approved") {

      const { error: updateError } = await supabase.from("clips").update({ status }).eq("id", clip.id);

      if (updateError) { setError(updateError.message); return; }

    } else {

      const { error: deleteRowError } = await supabase.from("clips").delete().eq("id", clip.id);

      if (deleteRowError) { setError(deleteRowError.message); return; }

      const { error: deleteFileError } = await supabase.storage.from("clips").remove([clip.storage_path]);

      if (deleteFileError) { setError(`Submission removed from review, but its storage file could not be deleted: ${deleteFileError.message}`); }

    }

    setReviewQueue((current) => current.filter((item) => item.id !== clip.id));

    if (status === "approved") setNotice(`@${clip.username}'s video is now public.`);

  }

  async function deleteOwnSubmission(clip: Clip) {

    if (!supabase) return;

    const { error: rowError } = await supabase.from("clips").delete().eq("id", clip.id);

    if (rowError) { setError(rowError.message); return; }

    const { error: fileError } = await supabase.storage.from("clips").remove([clip.storage_path]);

    if (fileError) setError(`Submission deleted, but its storage file could not be removed: ${fileError.message}`);

    setSubmissions((current) => current.filter((item) => item.id !== clip.id));

  }

  return (

    <main className="app-shell">

      <header className="topbar">

        <a className="brand" href="#home" onClick={() => setView("feed")} aria-label="Mo's Spoilerz home">

          <span>MO'S <b>SPOILERZ</b></span>

          <small>Unofficial fan community</small>

        </a>

        <div className="topbar-actions">

          <details className="legal-menu">

            <summary>Info</summary>

            <div className="legal-menu-panel"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><span>Not affiliated with Rockstar Games or Take-Two Interactive.</span></div>

          </details>

          {userId ? (

            <>

              {isAdmin && <button className="quiet-button" type="button" onClick={() => { setError(""); setView("review"); }}>Review queue</button>}

              <button className="account-button" type="button" onClick={signOut}>@{username} <span>Sign out</span></button>

            </>

          ) : <><button className="quiet-button" type="button" onClick={() => openAuth("signin")}>Sign in</button><button className="quiet-button" type="button" onClick={() => openAuth("signup")}>Sign up</button></>}

          <button className="upload-top-button" type="button" onClick={() => { setError(""); setView("upload"); }}><span>+</span> Upload</button>

        </div>

      </header>

      <section className={`main-view ${view === "upload" ? "upload-view" : view === "review" || view === "submissions" ? "dashboard-view" : "feed-view"}`} id="home">

        {view === "feed" ? (

          loading ? (

            <div className="empty-feed"><p className="section-label">MO'S SPOILERZ / VIDEO FEED</p><h1>Loading videos<span>.</span></h1></div>

          ) : !isSupabaseConfigured ? (

            <div className="empty-feed"><p className="section-label">MO'S SPOILERZ / VIDEO FEED</p><h1>Connect<br />the wire<span>.</span></h1><p className="empty-copy">Add your Supabase project URL and public key to load the feed.</p></div>

          ) : !userId ? (

<div className="empty-feed auth-gate">
  <p className="section-label">MO'S SPOILERS — GTA 6 SPECIAL</p>
  <h1>No waiting.<br />No filters<span>.</span></h1>
  <p className="empty-copy">
    All the biggest spoilers in one place featuring exclusive GTA 6 leaks, gameplay, and story clips today. Create a free account to unlock approved videos, upload clips, and join the discussion.
  </p>
  <div className="gate-actions">
    <button className="primary-button" type="button" onClick={() => openAuth("signup")}>
      Unlock GTA 6 &amp; All Videos <span>↗</span>
    </button>
    <button className="gate-signin" type="button" onClick={() => openAuth("signin")}>
      Already a member? Sign in
    </button>
  </div>
</div>



          ) : clips.length ? (

            <div className="clip-feed" ref={feedRef} aria-label="Approved video feed">

              {clips.map((clip) => <VideoCard key={clip.id} clip={clip} signedIn={!!userId} onRequireAuth={() => openAuth("signup")} onToggleLike={toggleLike} onComment={postComment} />)}

              <div className="feed-sentinel" ref={loadMoreRef} aria-live="polite">{loadingMoreClips ? "LOADING MORE VIDEOS" : hasMoreClips ? "SCROLL FOR MORE" : "YOU’RE ALL CAUGHT UP"}</div>

            </div>

          ) : (

            <div className="empty-feed"><p className="section-label">MO'S SPOILERZ / VIDEO FEED</p><h1>No approved<br />videos yet<span>.</span></h1><p className="empty-copy">Be the first member to submit a video for review.</p><button className="primary-button" type="button" onClick={() => setView("upload")}>Submit a video <span>↗</span></button></div>

          )

        ) : view === "upload" ? (

          userId ? (

            <div className="upload-panel">

              <div className="upload-heading"><p className="section-label">MO'S SPOILERZ / NEW SUBMISSION</p><h1>Send it<br />for review<span>.</span></h1><p className="empty-copy">Your video stays private until Mo approves it.</p></div>

              <form className="upload-form" onSubmit={uploadVideo}>

                <input ref={fileInput} className="file-input" type="file" accept="video/*" disabled={saving} onChange={(event) => chooseFile(event.target.files?.[0])} />

                {selectedVideo ? (

                  <div className="selected-video"><video src={selectedVideo.url} controls muted playsInline /><div className="selected-file-info"><strong>{selectedVideo.file.name}</strong><span>{(selectedVideo.file.size / (1024 * 1024)).toFixed(1)} MB</span></div><button className="text-button" type="button" disabled={saving} onClick={() => { URL.revokeObjectURL(selectedVideo.url); setSelectedVideo(null); if (fileInput.current) fileInput.current.value = ""; }}>Remove file</button></div>

                ) : (

                  <button className="drop-zone" type="button" onClick={() => fileInput.current?.click()}><span className="drop-icon">+</span><strong>Choose a video</strong><span>MP4, MOV, or WebM · up to 50 MB</span></button>

                )}

                <label className="field-label" htmlFor="clip-title">VIDEO TITLE</label>

                <input className="text-field" id="clip-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={70} placeholder="Give this clip a name" required disabled={saving} />

                <label className="field-label" htmlFor="clip-caption">CAPTION <span>OPTIONAL</span></label>

                <textarea className="text-field caption-field" id="clip-caption" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={180} placeholder="Add a little context" disabled={saving} />

                {error && <p className="error-message" role="alert">{error}</p>}

                {saving && <div className="upload-progress" role="status"><div><span>{uploadStatus}</span><strong>{uploadProgress}%</strong></div><progress max="100" value={uploadProgress} /><small>Your video is private during upload and review.</small></div>}

                <button className="primary-button submit-button" type="submit" disabled={!selectedVideo || !title.trim() || saving}>{saving ? "Uploading privately…" : "Submit for review"}<span>↗</span></button>

                <p className="storage-note">ONLY APPROVED VIDEOS APPEAR IN THE MEMBERS FEED</p>

              </form>

            </div>

          ) : <div className="empty-feed"><p className="section-label">UPLOADS ARE REVIEWED</p><h1>Sign in<br />to submit<span>.</span></h1><p className="empty-copy">Create an account with a verified email. Videos stay private until approved.</p><button className="primary-button" type="button" onClick={() => openAuth("signup")}>Create account <span>↗</span></button></div>

        ) : view === "review" ? (

          <div className="dashboard-panel">

            <div className="dashboard-heading"><p className="section-label">PRIVATE ADMIN AREA</p><h1>Review queue<span>.</span></h1><p>Videos here are not public. Watch each submission, then approve it or reject and delete it.</p></div>

            {!isAdmin ? <p className="error-message">This account is not an administrator.</p> : reviewQueue.length ? <div className="review-list">{reviewQueue.map((clip) => <ReviewCard key={clip.id} clip={clip} onApprove={(item) => moderateClip(item, "approved")} onReject={(item) => moderateClip(item, "rejected")} />)}</div> : <p className="empty-dashboard">No submissions waiting for review.</p>}

          </div>

        ) : (

          <div className="dashboard-panel">

            <div className="dashboard-heading"><p className="section-label">YOUR ACCOUNT / @{username}</p><h1>My submissions<span>.</span></h1><p>Pending videos are private. Approved videos join the public feed.</p></div>

            {submissions.length ? <div className="review-list">{submissions.map((clip) => <article className="submission-row" key={clip.id}><div><span className={`submission-status status-${clip.status}`}>{clip.status}</span><h2>{clip.title}</h2><p>{clip.caption}</p></div><div className="submission-actions">{clip.status === "pending" && <button className="text-button" type="button" onClick={() => deleteOwnSubmission(clip)}>Withdraw</button>}</div></article>)}</div> : <p className="empty-dashboard">No pending submissions.</p>}

          </div>

        )}

        {notice && <p className="notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></p>}

        {error && view !== "upload" && <p className="feed-error" role="alert">{error}</p>}

      </section>

      <nav className="bottom-nav" aria-label="Main navigation">

        <button className={view === "feed" ? "nav-active" : ""} type="button" onClick={() => setView("feed")} aria-current={view === "feed" ? "page" : undefined}><span className="nav-icon">▣</span>Feed</button>

        <button className={view === "upload" ? "nav-active" : ""} type="button" onClick={() => { setError(""); setView("upload"); }} aria-current={view === "upload" ? "page" : undefined}><span className="nav-icon nav-plus">+</span>Upload</button>

        {userId && <button className={view === "submissions" ? "nav-active" : ""} type="button" onClick={() => setView("submissions")} aria-current={view === "submissions" ? "page" : undefined}><span className="nav-icon">◷</span>My posts</button>}

        {isAdmin && <button className={view === "review" ? "nav-active" : ""} type="button" onClick={() => setView("review")} aria-current={view === "review" ? "page" : undefined}><span className="nav-icon">✓</span>Review</button>}

      </nav>

      {authMode && (

        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !authBusy) setAuthMode(null); }}>

          <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">

            <button className="modal-close" type="button" onClick={() => setAuthMode(null)} aria-label="Close dialog" disabled={authBusy}>×</button>

            <p className="section-label">MO'S SPOILERZ / MEMBER ACCESS</p>

            <h2 id="auth-title">{authMode === "signup" ? <>MAKE YOUR<br /><em>HANDLE.</em></> : <>BACK ON<br /><em>THE FEED.</em></>}</h2>

            <p className="auth-intro">{authMode === "signup" ? "Create an account with your email, a username, and a password. Verify your email before entering the feed." : "Sign in with your verified email and password."} Complete the bot check to continue.</p>

            <form className="auth-form" onSubmit={handleAuth}>

              <label className="field-label" htmlFor="auth-email">EMAIL</label>

              <input className="text-field" id="auth-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required disabled={authBusy} />


                {authMode === "signup" && (
                <>
                    <label className="field-label" htmlFor="auth-username">
                    USERNAME
                    </label>
                    <input
                    className="text-field"
                    id="auth-username"
                    name="username"
                    type="text"
                    minLength={3}
                    maxLength={20}
                    autoComplete="username"
                    pattern="[A-Za-z0-9_]{3,20}"
                    title="Username must be 3–20 characters using only letters, numbers and underscores."
                    placeholder="Choose a unique username"
                    required
                    disabled={authBusy}
                    />
                </>
                )}
              <label className="field-label" htmlFor="auth-password">PASSWORD</label>

                <input
                className="text-field"
                id="auth-password"
                name="password"
                type="password"
                autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                minLength={12}
                pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[^A-Za-z0-9]).{12,}"
                title="Password must be at least 12 characters and include an uppercase letter, lowercase letter, number and special character."
                placeholder="12+ characters, uppercase, number & symbol"
                required
                disabled={authBusy}
                />
              {captchaRequired ? captchaSiteKey ? <div className="turnstile-wrap"><Turnstile key={captchaRevision} siteKey={captchaSiteKey} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken("")} options={{ theme: "dark", action: authMode }} /></div> : <p className="auth-error">Turnstile is not configured for this site.</p> : null}

              {authError && <p className="auth-error" role="alert">{authError}</p>}

              <button className="primary-button submit-button" type="submit" disabled={authBusy || (captchaRequired && (!captchaSiteKey || !captchaToken))}>{authBusy ? "Please wait…" : authMode === "signup" ? "Create account" : "Sign in"}</button>

            </form>

            <p className="auth-switch">{authMode === "signup" ? "Already have an account?" : "New here?"}<button type="button" disabled={authBusy} onClick={() => openAuth(authMode === "signup" ? "signin" : "signup")}>{authMode === "signup" ? "Sign in" : "Create account"}</button></p>

            <p className="local-only-note">VERIFY YOUR EMAIL BEFORE ENTERING THE FEED</p>

          </section>

        </div>

      )}

      {verificationEmail && (
        <div className="modal-backdrop">
          <section
            className="auth-modal verification-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="verification-title"
            style={{ maxWidth: 480, textAlign: "center" }}
          >
            <div aria-hidden="true" style={{ fontSize: 52, marginBottom: 20 }}>✉</div>
            <p className="section-label">MO'S SPOILERZ / ONE LAST STEP</p>
            <h2 id="verification-title">CHECK YOUR<br /><em>EMAIL.</em></h2>
            <p style={{ color: "#c5c5c5", lineHeight: 1.7, margin: "20px 0" }}>
              Your account has been created. Before you can access the members feed,
              you need to verify your email address. Please also check Junk or Spam folders.
            </p>
            <div style={{ background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 10, padding: 16, margin: "20px 0", overflowWrap: "anywhere" }}>
              <strong>{verificationEmail}</strong>
            </div>
            <ol style={{ textAlign: "left", lineHeight: 1.9, paddingLeft: 24, margin: "24px 0" }}>
              <li>Open the email from Mo's Spoilerz.</li>
              <li>Click the verification link inside it.</li>
              <li>Return here and sign in to access the feed.</li>
            </ol>
            <p style={{ color: "#aaa", fontSize: 13, marginBottom: 24 }}>
              Can't see the email? Check your spam or junk folder.
            </p>
            <button
              className="primary-button submit-button"
              type="button"
              onClick={() => {
                setVerificationEmail("");
                openAuth("signin");
              }}
            >
              I've verified — sign in
            </button>
            <button
              type="button"
              onClick={() => setVerificationEmail("")}
              style={{ display: "block", margin: "16px auto 0", background: "none", border: "none", color: "#aaa", cursor: "pointer", padding: 10, font: "inherit" }}
            >
              I'll do this later
            </button>
          </section>
        </div>
      )}

    </main>

  );

}