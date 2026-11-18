"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Upload } from "tus-js-client";
import { isSupabaseConfigured, resumableUploadEndpoint, supabase, supabaseAnonKey } from "@/lib/supabase";

type ClipRecord = {
  id: string;
  title: string;
  caption: string;
  file_name: string;
  storage_path: string;
  owner_id: string;
  created_at: string;
};

type Clip = ClipRecord & { url: string };
type SelectedVideo = { file: File; url: string };
type View = "feed" | "upload";

const maxFileSize = 50 * 1024 * 1024;
const feedPageSize = 12;

function getClipUrl(clip: ClipRecord) {
  return supabase!.storage.from("clips").getPublicUrl(clip.storage_path).data.publicUrl;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (!error || typeof error !== "object") return fallback;

  const authError = error as { message?: string; code?: string; status?: number };
  const message = authError.message ?? "";
  const code = authError.code ?? "";

  if (code === "anonymous_provider_disabled" || /anonymous.*(disabled|not enabled)/i.test(message)) {
    return "Supabase blocked anonymous sign-up. In Authentication → Sign In / Providers, enable Anonymous Sign-Ins, save, then retry.";
  }
  if (code.includes("captcha") || /captcha/i.test(message)) {
    return "Supabase is requiring CAPTCHA for anonymous sign-up. Disable CAPTCHA for this flow, or add a CAPTCHA widget and token to the app.";
  }
  if (authError.status === 422 && /signup|sign up/i.test(message)) {
    return "Supabase rejected anonymous sign-up (422). Check that Anonymous Sign-Ins are enabled in Authentication → Sign In / Providers.";
  }

  return message || fallback;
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
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: apiKey,
      },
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

function ClipCard({ clip, canDelete, onDelete }: { clip: Clip; canDelete: boolean; onDelete: (clip: Clip) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);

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

  return (
    <article className="clip-card">
      <div className="video-frame">
        <video ref={videoRef} src={clip.url} muted loop playsInline preload="metadata" onClick={togglePlayback} />
        <button className="play-toggle" type="button" onClick={togglePlayback} aria-label={isPlaying ? "Pause video" : "Play video"}>{isPlaying ? "Ⅱ" : "▶"}</button>
      </div>
      <div className="clip-info">
        <h2>{clip.title}</h2>
        {clip.caption && <p className="clip-caption">{clip.caption}</p>}
        {canDelete && <button className="delete-button" type="button" onClick={() => onDelete(clip)}>Delete video</button>}
      </div>
    </article>
  );
}

export default function Home() {
  const [view, setView] = useState<View>("feed");
  const [clips, setClips] = useState<Clip[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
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
  const fileInput = useRef<HTMLInputElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  const nextCursorRef = useRef<ClipRecord | null>(null);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    async function loadClips() {
      try {
        const { data: sessionData, error: sessionError } = await supabase!.auth.getSession();
        if (sessionError) throw sessionError;
        if (active) setCurrentUserId(sessionData.session?.user.id ?? null);
        const { data, error: queryError } = await supabase!
          .from("clips")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(feedPageSize);
        if (queryError) throw queryError;
        const records = data as ClipRecord[];
        if (active) {
          nextCursorRef.current = records.at(-1) ?? null;
          setHasMoreClips(records.length === feedPageSize);
          setClips(records.map((clip) => ({ ...clip, url: getClipUrl(clip) })));
        }
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError, "Could not load the video feed."));
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadClips();

    return () => { active = false; };
  }, []);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !feedRef.current || !supabase || !hasMoreClips || clips.length === 0) return;

    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      const cursor = nextCursorRef.current;
      if (!entry.isIntersecting || !cursor || loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMoreClips(true);

      void (async () => {
        try {
          const { data, error: queryError } = await supabase!
            .from("clips")
            .select("*")
            .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(feedPageSize);
          if (queryError) throw queryError;
          if (!active) return;

          const records = data as ClipRecord[];
          nextCursorRef.current = records.at(-1) ?? null;
          setHasMoreClips(records.length === feedPageSize);
          setClips((current) => [...current, ...records.map((clip) => ({ ...clip, url: getClipUrl(clip) }))]);
        } catch (loadError) {
          if (active) setError(getErrorMessage(loadError, "Could not load more clips."));
        } finally {
          loadingMoreRef.current = false;
          if (active) setLoadingMoreClips(false);
        }
      })();
    }, { root: feedRef.current, rootMargin: "1000px 0px" });

    observer.observe(sentinel);
    return () => { active = false; observer.disconnect(); };
  }, [clips.length, hasMoreClips]);

  function chooseFile(file?: File) {
    setError("");
    if (!file) return;
    const isVideo = file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v|ogv)$/i.test(file.name);
    if (!isVideo) {
      setError("Choose a video file, such as MP4, MOV, or WebM.");
      return;
    }
    if (file.size > maxFileSize) {
      setError("Choose a video smaller than 50 MB.");
      return;
    }
    if (selectedVideo) {
      URL.revokeObjectURL(selectedVideo.url);
    }
    const url = URL.createObjectURL(file);
    setSelectedVideo({ file, url });
    setTitle((current) => current || file.name.replace(/\.[^.]+$/, ""));
  }

  async function uploadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedVideo || !title.trim()) return;
    setSaving(true);
    setUploadProgress(0);
    setUploadStatus("Uploading video");
    setError("");
    try {
      if (!supabase) throw new Error("Connect Supabase to upload videos.");
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      let session = sessionData.session;
      if (!session) {
        const { data, error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) throw signInError;
        if (!data.user || !data.session) throw new Error("Could not start an anonymous session.");
        session = data.session;
      }

      const clipId = crypto.randomUUID();
      const safeFileName = selectedVideo.file.name.replace(/[^\w.-]+/g, "-");
      const storagePath = `${session.user.id}/${clipId}-${safeFileName}`;
      await uploadResumable(selectedVideo.file, storagePath, session.access_token, setUploadProgress);
      setUploadStatus("Saving clip details");

      const { data: clipData, error: insertError } = await supabase
        .from("clips")
        .insert({
          id: clipId,
          title: title.trim(),
          caption: caption.trim(),
          file_name: selectedVideo.file.name,
          storage_path: storagePath,
          owner_id: session.user.id,
        })
        .select()
        .single();
      if (insertError) {
        await supabase.storage.from("clips").remove([storagePath]);
        throw insertError;
      }

      const savedClip = clipData as ClipRecord;
      setClips((current) => [{ ...savedClip, url: getClipUrl(savedClip) }, ...current]);
      URL.revokeObjectURL(selectedVideo.url);
      setSelectedVideo(null);
      setTitle("");
      setCaption("");
      setView("feed");
    } catch (uploadError) {
      setError(getErrorMessage(uploadError, "Could not save this video. Try a smaller file."));
    } finally {
      setSaving(false);
      setUploadProgress(0);
      setUploadStatus("Uploading video");
    }
  }

  async function deleteVideo(clip: Clip) {
    try {
      if (!supabase) throw new Error("Connect Supabase to manage videos.");
      const { error: storageError } = await supabase.storage.from("clips").remove([clip.storage_path]);
      if (storageError) throw storageError;
      const { error: rowError } = await supabase.from("clips").delete().eq("id", clip.id);
      if (rowError) throw rowError;
      setClips((current) => current.filter((item) => item.id !== clip.id));
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, "Could not delete this video. Please try again."));
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" onClick={() => setView("feed")} aria-label="Mo's Spoilerz home">
          <span>MO&apos;S <b>SPOILERZ</b></span>
        </a>
        <button className="upload-top-button" type="button" onClick={() => setView("upload")}><span>+</span> Upload</button>
      </header>

      <section className={`main-view ${view === "upload" ? "upload-view" : "feed-view"}`} id="home">
        {view === "feed" ? (
          loading ? (
            <div className="empty-feed"><p className="section-label">MO&apos;S SPOILERZ / VIDEO FEED</p><h1>Loading clips<span>.</span></h1></div>
          ) : !isSupabaseConfigured ? (
            <div className="empty-feed">
              <p className="section-label">MO&apos;S SPOILERZ / VIDEO FEED</p>
              <h1>Connect<br />the wire<span>.</span></h1>
              <p className="empty-copy">Add your Supabase project URL and public key to connect the shared video feed.</p>
              <p className="storage-note">SET NEXT_PUBLIC_SUPABASE_URL AND NEXT_PUBLIC_SUPABASE_ANON_KEY</p>
            </div>
          ) : clips.length ? (
            <div className="clip-feed" ref={feedRef} aria-label="Video feed">
              {clips.map((clip) => <ClipCard key={clip.id} clip={clip} canDelete={clip.owner_id === currentUserId} onDelete={deleteVideo} />)}
              <div className="feed-sentinel" ref={loadMoreRef} aria-live="polite">
                {loadingMoreClips ? "LOADING MORE CLIPS" : hasMoreClips ? "SCROLL FOR MORE" : "YOU’RE ALL CAUGHT UP"}
              </div>
            </div>
          ) : (
            <div className="empty-feed">
              <p className="section-label">MO&apos;S SPOILERZ / VIDEO FEED</p>
              <h1>Nothing on<br />the wire<span>.</span></h1>
              <p className="empty-copy">Your video feed is empty. Add a clip to start your library.</p>
              <button className="primary-button" type="button" onClick={() => setView("upload")}>Upload your first video <span>↗</span></button>
              <p className="storage-note">PUBLIC CLIPS STORED IN SUPABASE</p>
            </div>
          )
        ) : (
          <div className="upload-panel">
            <div className="upload-heading">
              <p className="section-label">MO&apos;S SPOILERZ / NEW VIDEO</p>
              <h1>Drop it<br />in the feed<span>.</span></h1>
              <p className="empty-copy">Choose a video, give it a name, and add it to your clips.</p>
            </div>
            <form className="upload-form" onSubmit={uploadVideo}>
              <input ref={fileInput} className="file-input" type="file" accept="video/*" disabled={saving} onChange={(event) => chooseFile(event.target.files?.[0])} />
              {selectedVideo ? (
                <div className="selected-video">
                  <video src={selectedVideo.url} controls muted playsInline />
                  <div className="selected-file-info"><strong>{selectedVideo.file.name}</strong><span>{(selectedVideo.file.size / (1024 * 1024)).toFixed(1)} MB</span></div>
                  <button className="text-button" type="button" disabled={saving} onClick={() => { URL.revokeObjectURL(selectedVideo.url); setSelectedVideo(null); if (fileInput.current) fileInput.current.value = ""; }}>Remove file</button>
                </div>
              ) : (
                <button className="drop-zone" type="button" onClick={() => fileInput.current?.click()}>
                  <span className="drop-icon">+</span>
                  <strong>Choose a video</strong>
                  <span>MP4, MOV, or WebM · up to 50 MB</span>
                </button>
              )}
              <label className="field-label" htmlFor="clip-title">VIDEO TITLE</label>
              <input className="text-field" id="clip-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={70} placeholder="Give this clip a name" required disabled={saving} />
              <label className="field-label" htmlFor="clip-caption">CAPTION <span>OPTIONAL</span></label>
              <textarea className="text-field caption-field" id="clip-caption" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={180} placeholder="Add a little context" disabled={saving} />
              {error && <p className="error-message" role="alert">{error}</p>}
              {saving && <div className="upload-progress" role="status"><div><span>{uploadStatus}</span><strong>{uploadProgress}%</strong></div><progress max="100" value={uploadProgress} /><small>Upload resumes automatically after temporary connection drops.</small></div>}
              <button className="primary-button submit-button" type="submit" disabled={!selectedVideo || !title.trim() || saving || !isSupabaseConfigured}>{saving ? "Uploading video…" : "Add to feed"}<span>↗</span></button>
              <p className="storage-note">STORED IN SUPABASE. PUBLICLY VISIBLE IN THE FEED.</p>
            </form>
          </div>
        )}
        {error && view === "feed" && <p className="feed-error" role="alert">{error}</p>}
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <button className={view === "feed" ? "nav-active" : ""} type="button" onClick={() => setView("feed")} aria-current={view === "feed" ? "page" : undefined}><span className="nav-icon">▣</span>Feed</button>
        <button className={view === "upload" ? "nav-active" : ""} type="button" onClick={() => { setError(""); setView("upload"); }} aria-current={view === "upload" ? "page" : undefined}><span className="nav-icon nav-plus">+</span>Upload</button>
      </nav>
    </main>
  );
}