"use client";

import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { FiEdit3, FiShuffle } from "react-icons/fi";
import {
  HiArrowRight, HiOutlineArrowRightOnRectangle, HiOutlineBars2,
  HiOutlineClock, HiOutlineMagnifyingGlass, HiOutlineQueueList,
} from "react-icons/hi2";
import { ChannelName, LiveBadge, Wordmark, displayName } from "../station-ui";
import disc from "../../public/img/disc.png";
import { api } from "../../api/live";
import type { Dashboard, Song } from "../../../shared/playlist";
import styles from "./admin.module.css";

type LibraryTrack = Song & { album?: string; artwork?: string };

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  return [hours || null, Math.floor(seconds / 60) % 60, seconds % 60]
    .filter(n => n !== null).map((n, i) => String(n).padStart(hours && !i ? 1 : 2, "0")).join(":");
}

function move(tracks: Song[], from: number, to: number) {
  const copy = tracks.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

async function request(path: string, method: string, token?: string, body?: string) {
  const response = await fetch(api + "/api/admin/" + path, {
    method, body, cache: "no-store", signal: AbortSignal.timeout(15000),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const missing = response.status === 404 || response.status === 405;
    const message = missing && process.env.NODE_ENV === "development"
      ? "Admin API missing. Restart npm run dev in the project root."
      : (path === "login" ? "Sign-in failed" : "Could not load or save admin data") +
        " (HTTP " + response.status + ").";
    throw Object.assign(new Error(result?.error || message), { status: response.status });
  }
  return result;
}

export default function Admin() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<Dashboard>();
  const [draft, setDraft] = useState<Song[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [history, setHistory] = useState(false);
  const [metadataMode, setMetadataMode] = useState(false);
  const [libraryTracks, setLibraryTracks] = useState<LibraryTrack[]>([]);
  const [libraryRevision, setLibraryRevision] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [metadataDraft, setMetadataDraft] = useState({ title: "", artist: "", album: "", artwork: "" });
  const [metadataDirty, setMetadataDirty] = useState(false);
  const [drag, setDrag] = useState<{ id: string; target: string }>();
  const list = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const tracks = draft ?? data?.tracks ?? [];
  const current = tracks.findIndex(t => t.id === data?.current);
  const next = (current + 1) % tracks.length;
  const duplicates = new Set(data?.duplicates);
  const visible = tracks.map((track, index) => ({ track, index })).filter(({ track }) =>
    (track.title + " " + track.artist).toLowerCase().includes(query.trim().toLowerCase()));
  const selectedTrack = libraryTracks.find(track => track.id === selectedId);

  function logout() {
    setToken(""); setData(undefined); setDraft(undefined); setHistory(false);
    setMetadataMode(false); setLibraryTracks([]); setLibraryRevision(""); setSelectedId(""); setMetadataDirty(false);
    setQuery(""); setMessage("");
  }

  async function load(password?: string, save = false) {
    setBusy(true);
    setMessage("");
    try {
      if (!window.isSecureContext) throw Error("Sign in over HTTPS or localhost to protect your password.");
      const auth = password ? (await request("login", "POST", undefined, password)).token : token;
      const result: Dashboard = await request("playlist", save ? "PUT" : "GET", auth,
        save ? JSON.stringify({ order: tracks.map(t => t.id), revision: data?.revision, start: data?.start }) : undefined);
      setToken(auth);
      setData(result);
      setDraft(undefined);
      if (save) setMessage("Order saved");
    } catch (error) {
      if ((error as { status?: number }).status === 401) logout();
      setMessage(error instanceof Error ? error.message : "Could not reach the station.");
    } finally {
      setBusy(false);
    }
  }

  async function loadMetadata() {
    setBusy(true);
    setMessage("");
    try {
      const result = await request("library", "GET", token) as { tracks: LibraryTrack[]; revision: string };
      setLibraryTracks(result.tracks);
      setLibraryRevision(result.revision);
      setSelectedId(current => result.tracks.some(track => track.id === current) ? current : result.tracks[0]?.id || "");
      const selected = result.tracks.find(track => track.id === selectedId) ?? result.tracks[0];
      if (selected) setMetadataDraft({ title: selected.title, artist: selected.artist, album: selected.album || "", artwork: selected.artwork?.startsWith("http") ? selected.artwork : "" });
      setMetadataDirty(false);
      setMetadataMode(true);
      setHistory(false);
      setQuery("");
    } catch (error) {
      if ((error as { status?: number }).status === 401) logout();
      setMessage(error instanceof Error ? error.message : "Could not load songs.");
    } finally {
      setBusy(false);
    }
  }

  function selectMetadataTrack(track: LibraryTrack) {
    if (metadataDirty && !confirm("Discard unsaved metadata changes?")) return;
    setSelectedId(track.id);
    setMetadataDraft({ title: track.title, artist: track.artist, album: track.album || "", artwork: track.artwork?.startsWith("http") ? track.artwork : "" });
    setMetadataDirty(false);
    setMessage("");
  }

  async function saveMetadata(event: FormEvent) {
    event.preventDefault();
    if (!selectedTrack) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await request("library", "PUT", token, JSON.stringify({
        id: selectedId, revision: libraryRevision, ...metadataDraft,
      })) as { tracks: LibraryTrack[]; revision: string };
      setLibraryTracks(result.tracks);
      setLibraryRevision(result.revision);
      setMetadataDirty(false);
      setMessage("Song information saved");
      const saved = result.tracks.find(track => track.id === selectedId);
      if (saved && data) setData({ ...data, tracks: data.tracks.map(track => track.id === saved.id ? { ...track, title: saved.title, artist: saved.artist } : track) });
    } catch (error) {
      if ((error as { status?: number }).status === 401) logout();
      setMessage(error instanceof Error ? error.message : "Could not save song information.");
    } finally {
      setBusy(false);
    }
  }

  // Refresh at track boundaries without replacing unsaved edits.
  useEffect(() => {
    if (!data || busy) return;
    let cancelled = false;
    let timer: number;
    const live = data.tracks.find(t => t.id === data.current)!;
    async function refresh() {
      try {
        const result: Dashboard = await request("playlist", "GET", token);
        if (cancelled) return;
        if (draft && result.revision !== data!.revision) {
          setMessage("Playlist changed elsewhere. Reload to get the new order.");
          return;
        }
        setData(result);
      } catch (error) {
        if (cancelled) return;
        if ((error as { status?: number }).status === 401) {
          logout(); setMessage("Session expired. Sign in again.");
        } else timer = window.setTimeout(refresh, 15000);
      }
    }
    timer = window.setTimeout(refresh, Math.max(1000, Math.min(30000, data.start + live.durationMs - data.now + 200)));
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [data, token, busy, !!draft]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function edit(order: Song[]) {
    setDraft(order);
    setMessage("");
  }

  function shuffle() {
    const rest = tracks.filter((_, i) => i !== current);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    rest.splice(current, 0, tracks[current]);
    edit(rest);
    setQuery("");
  }

  function startDrag(e: PointerEvent<HTMLButtonElement>, id: string) {
    if (e.button !== 0 || !e.isPrimary || !list.current) return;
    const handle = e.currentTarget;
    const box = list.current;
    handle.setPointerCapture(e.pointerId);
    let y = e.clientY;
    let target = id;
    setDrag({ id, target });
    function update() {
      const rect = box.getBoundingClientRect();
      const direction = y < rect.top + 35 ? -1 : y > rect.bottom - 35 ? 1 : 0;
      if (direction) box.scrollTop += direction * 7;
      const row = document.elementFromPoint(rect.left + rect.width / 2,
        Math.max(rect.top + 2, Math.min(rect.bottom - 2, y)))?.closest<HTMLElement>("[data-song]");
      if (row?.dataset.song && row.dataset.song !== target) {
        target = row.dataset.song;
        setDrag({ id, target });
      }
      frame.current = requestAnimationFrame(update);
    }
    handle.onpointermove = event => { y = event.clientY; };
    handle.onlostpointercapture = () => {
      cancelAnimationFrame(frame.current);
      setDrag(undefined);
      handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
    };
    handle.onpointerup = () => {
      if (target !== id) edit(move(tracks, tracks.findIndex(t => t.id === id), tracks.findIndex(t => t.id === target)));
    };
    update();
  }

  const brand = <a className={styles.brand} href="/" aria-label="Back to radio"><Wordmark /></a>;
  if (!data) return (
    <main className={styles.login}>
      {brand}
      <section aria-label="Station admin">
        <div className="art">
          <div className="disc"><img src={disc.src} alt="" /></div>
        </div>
        <form className="controls" method="post" onSubmit={e => {
          e.preventDefault();
          const password = String(new FormData(e.currentTarget).get("password"));
          e.currentTarget.reset();
          void load(password);
        }}>
          <div className="row channel">
            <ChannelName />
            <label htmlFor="password">Admin access</label>
          </div>
          <div className={styles.field}>
            <input id="password" name="password" type="password" placeholder="Password" required autoComplete="current-password" />
            <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}<HiArrowRight size={22} /></button>
          </div>
          <div role="status">{message}</div>
        </form>
      </section>
    </main>
  );

  return (
    <div className={styles.admin}>
      <header>{brand}</header>
      <div className={styles.heading}>
        <ChannelName />
        <button onClick={() => {
          if (metadataMode) {
            if (!metadataDirty || confirm("Discard unsaved metadata changes?")) {
              setMetadataMode(false); setQuery(""); setMessage("");
            }
          } else setHistory(!history);
        }}>
          {metadataMode ? <><HiOutlineQueueList />Rotation</> : history ? <><HiOutlineQueueList />Rotation</> : <><HiOutlineClock />History</>}
        </button>
        {!history && !metadataMode && <button disabled={busy} onClick={() => void loadMetadata()}><FiEdit3 />Edit songs</button>}
        <button disabled={busy} onClick={logout}><HiOutlineArrowRightOnRectangle />Sign out</button>
      </div>
      <div className={styles.summary}>
        <h2>{metadataMode ? "Song information" : history ? "Playback history" : tracks.length + " tracks"}</h2>
        <span>{metadataMode ? libraryTracks.length + " songs" : history ? "Local time" : duration(tracks.reduce((sum, t) => sum + t.durationMs, 0))}</span>
      </div>
      {metadataMode ? <div className={styles.metadataWorkspace}>
        <section className={styles.metadataList} aria-label="Choose a song to edit">
          <label className={styles.metadataSearch}><HiOutlineMagnifyingGlass /><input aria-label="Find a song" type="search" placeholder="Find a song" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <div className={styles.metadataSongs}>
            {libraryTracks.filter(track => (track.title + " " + track.artist).toLowerCase().includes(query.trim().toLowerCase())).map(track =>
              <button type="button" key={track.id} aria-pressed={selectedId === track.id} onClick={() => selectMetadataTrack(track)}>
                <strong>{displayName(track.title)}</strong><span>{displayName(track.artist)}</span>
              </button>)}
          </div>
        </section>
        {selectedTrack ? <section className={styles.metadataDetail} aria-label="Edit song information">
          <form className={styles.metadataForm} onSubmit={saveMetadata}>
            <label>Title<input value={metadataDraft.title} maxLength={200} required onChange={e => { setMetadataDraft({ ...metadataDraft, title: e.target.value }); setMetadataDirty(true); }} /></label>
            <label>Artist<input value={metadataDraft.artist} maxLength={200} required onChange={e => { setMetadataDraft({ ...metadataDraft, artist: e.target.value }); setMetadataDirty(true); }} /></label>
            <label>Album<input value={metadataDraft.album} maxLength={200} onChange={e => { setMetadataDraft({ ...metadataDraft, album: e.target.value }); setMetadataDirty(true); }} /></label>
            <label>Artwork URL<input value={metadataDraft.artwork} type="url" placeholder={selectedTrack.artwork ? "Keep current artwork" : "https://…"} onChange={e => { setMetadataDraft({ ...metadataDraft, artwork: e.target.value }); setMetadataDirty(true); }} /></label>
            <button className={styles.primary} disabled={!metadataDirty || busy}>Save song info <HiArrowRight /></button>
          </form>
        </section> : <div className={styles.note}>No songs match that search.</div>}
        {selectedTrack && <section className={styles.playerPreview} aria-label="Player preview">
            <div className={styles.previewArt}>
              <img src={metadataDraft.artwork || selectedTrack.artwork || disc.src} alt="" />
            </div>
            <div className={styles.previewChannel}><ChannelName /><LiveBadge /></div>
            <div className={styles.previewTrack}><strong>{displayName(metadataDraft.title || "Track title")}</strong><span>{displayName(metadataDraft.artist || "Artist")}</span></div>
            <div className={styles.previewProgress}><i /></div>
            <div className={styles.previewTimes}><span>01:24</span><span>−02:18</span></div>
        </section>}
      </div> : history ? <>
        <div className={styles.note}>Last 20 scheduled plays</div>
        <div className={styles.list}>{data.history.map(t =>
          <div className={styles.row} key={t.start}>
            <time>{new Date(t.start).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time>
            <div className={styles.song}><h2>{displayName(t.title)}</h2><p>{displayName(t.artist)}</p></div>
            <small>{duration(t.durationMs)}</small>
          </div>)}</div>
      </> : <>
        <div className={styles.tools}>
          <label><HiOutlineMagnifyingGlass /><input aria-label="Search songs" type="search" placeholder="Search songs or artists" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <button onClick={shuffle} disabled={busy || tracks.length < 3}><FiShuffle /> Shuffle all</button>
        </div>
        <div className={styles.note}><button className={styles.jump} onClick={() => {
          setQuery("");
          requestAnimationFrame(() => list.current?.querySelector("[data-live=true]")?.scrollIntoView({ block: "center" }));
        }}>Find live track</button> · Drag to reorder{data.duplicates.length > 0 && " · " + data.duplicates.length + " possible duplicates"}</div>
        <div ref={list} className={styles.list}>
          {!visible.length && <div className={styles.note}>No matching tracks</div>}
          {visible.map(({ track, index }) => (
            <div key={track.id} data-song={track.id} data-live={index === current} className={styles.row}
              data-drag={drag?.id === track.id} data-target={drag?.target === track.id}>
              <button disabled={busy} className={styles.grip} aria-label={"Move " + track.title + " using arrow keys"}
                onPointerDown={e => startDrag(e, track.id)}
                onKeyDown={e => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  const to = visible[visible.findIndex(v => v.index === index) + (e.key === "ArrowUp" ? -1 : 1)];
                  if (to) edit(move(tracks, index, to.index));
                }}><HiOutlineBars2 /><span>{String(index + 1).padStart(2, "0")}</span></button>
              <div className={styles.song} title={track.title + " — " + track.artist}>
                <h2>{displayName(track.title)}</h2><p>{displayName(track.artist)}</p>
                {duplicates.has(track.id) && <em>Possible duplicate</em>}
              </div>
              <small>{duration(track.durationMs)}</small>
              {index === current ? <div className={styles.live}><LiveBadge /></div> :
                index === next ? <b className={styles.next}>Up next</b> :
                <button disabled={busy} className={styles.queue} onClick={() => {
                  edit(move(tracks, index, current + (index < current ? 0 : 1)));
                  setQuery("");
                }}>Play next</button>}
            </div>
          ))}
        </div>
      </>}
      <footer>
        <div role="status">{message || (metadataDirty ? "Unsaved song info" : draft ? "Unsaved changes" : "")}</div>
        <button disabled={busy} onClick={() => {
          if (metadataMode) {
            if (!metadataDirty || confirm("Discard unsaved metadata changes and reload?")) void loadMetadata();
          } else if (!draft || confirm("Discard unsaved changes and reload?")) void load();
        }}>Reload</button>
        {!metadataMode && <button className={styles.primary} disabled={!draft || busy} onClick={() => void load(undefined, true)}>Save order <HiArrowRight /></button>}
      </footer>
    </div>
  );
}
