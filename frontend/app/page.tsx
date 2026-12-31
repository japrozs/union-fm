"use client";
import { ChannelName, LiveBadge, Wordmark, displayName } from "./station-ui";
import disc from "../public/img/disc.png";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { HiArrowRight, HiVolumeOff, HiVolumeUp } from "react-icons/hi";
import { GiPauseButton } from "react-icons/gi";
import { FiAtSign } from "react-icons/fi";
import { ChatPreview } from "./chat-preview";
import { HiXMark, HiPlay } from "react-icons/hi2";
import { radio, type State } from "../audio/radio";
import { useScreenWakeLock } from "./useScreenWakeLock";

const editorAlbums: [string, string, string][] = [
  ["Ignorance Is Bliss — Skepta", "https://www.discogs.com/release/13713464-Skepta-Ignorance-Is-Bliss", "https://is1-ssl.mzstatic.com/image/thumb/Music123/v4/c1/ee/a9/c1eea925-4340-7189-7d3a-07ed3d7c50d0/193483785837.jpg/500x0w.webp"],
  ["Ruff Around The Edges — Raf Saperra", "https://www.discogs.com/release/26401742-Raf-Saperra-Ruff-Around-The-Edges", "https://m.media-amazon.com/images/I/A1-S8liljyL._AC_UL480_.jpg"],
  ["5 Deadly Venomz — Raf Saperra", "https://www.discogs.com/master/3793214-Raf-Saperra-5-Deadly-Venoms-", "https://m.media-amazon.com/images/I/81a3wdmzgrL._AC_UL480_.jpg"],
  ["No Idols — Domo Genesis & The Alchemist", "https://www.discogs.com/release/27100326-Domo-Genesis-The-Alchemist-No-Idols", "https://m.media-amazon.com/images/I/B12J8PW6CpL._AC_UL480_.jpg"],
  ["Illmatic — Nas", "https://www.discogs.com/release/392604-Nas-Illmatic", "https://m.media-amazon.com/images/I/71ufaET1CHS._AC_UL480_.jpg"],
  ["Boy In Da Corner — Dizzee Rascal", "https://www.discogs.com/release/178341-Dizzee-Rascal-Boy-In-Da-Corner", "https://m.media-amazon.com/images/I/71jdWxd5HYL._AC_UL480_.jpg"],
  ["We’re All Alone In This Together — Dave", "https://www.discogs.com/release/19629565-Dave-Were-All-Alone-In-This-Together", "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/e7/75/65/e7756565-3351-60a3-562a-8f168f64c2b4/00602438588909_Cover.jpg/500x0w.webp"],
  ["DON KBRN — Eladio Carrión", "https://www.discogs.com/master/4395006-Eladio-Carrion-DON-KBRN", "https://m.media-amazon.com/images/I/81nrMviUXNL._AC_UL480_.jpg"],
  ["Numéro D’Écrou — La Rvfleuze", "https://www.discogs.com/master/4239498-La-Rvfleuze-Numero-DÉcrou", "https://m.media-amazon.com/images/I/81vkmNfjwDL._AC_UL480_.jpg"],
  ["No Turning Back", "https://open.spotify.com/album/6oIBwTH7nRFbIOtbewYEAO", "https://m.media-amazon.com/images/I/81lkvij6UwL._AC_UL480_.jpg"],
];
// BEGIN library:sync contributors
const contributorNames = ["dysleks1k","ezraadams17"] as const;
// END library:sync contributors
const previewContributors = [
  "alex", "mika", "turntablist", "nightshift", "lowkeylola",
  "beatarchive", "tunehunter", "soulselecta", "cassettekid", "afterhours",
];

function DiscArtwork({ artwork }: { artwork?: string }) {
  const target = artwork && artwork !== "/union.svg" ? artwork : null;
  const [current, setCurrent] = useState<string | null>(null);
  const [result, setResult] = useState<{ src: string; ok: boolean } | null>(null);

  // Keep the current image underneath until the replacement has finished loading.
  const ready = result?.src === target;
  const next = ready && !result.ok ? null : target;
  return (
    <div className="cover">
      {current && <img key={current} className="album" src={current} alt="" />}
      {current !== next && (
        <img key={next ?? "rainbow"} src={next ?? disc.src} alt=""
          className={next ? (ready ? "album dither" : "pending") : "dither"}
          onLoad={() => next && setResult({ src: next, ok: true })}
          onError={() => next && setResult({ src: next, ok: false })}
          onAnimationEnd={() => {
            setCurrent(next);
            setResult(null);
          }} />
      )}
    </div>
  );
}

function AtlantaTime() {
  const [time, setTime] = useState("");
  useEffect(() => {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const update = () => setTime(formatter.format(new Date()));
    update();
    const interval = window.setInterval(update, 30_000);
    return () => window.clearInterval(interval);
  }, []);
  return <span className="skyline-time" aria-label={time ? `Atlanta time ${time}` : "Atlanta time"}>
    {time ? `${time} – ATLANTA` : "––:–– – ATLANTA"}
  </span>;
}

const clock = (ms: number) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export default function Home() {
  const dotsCurrent = useRef(0);
  const dotsTarget = useRef(0);
  const dotsCurrentY = useRef(0);
  const dotsTargetY = useRef(0);
  const dotsFrame = useRef<number | null>(null);
  const dotsLastTime = useRef(0);
  const dotsElement = useRef<HTMLElement | null>(null);
  const [intro, setIntro] = useState(true);
  const [panel, setPanel] = useState<"chat" | "info" | "radio">("radio");
  const engine = useRef<ReturnType<typeof radio> | null>(null);
  const [{ live, elapsed, on, status }, set] = useState<State>({
    elapsed: 0,
    on: false,
    status: "Connecting",
  });
  useEffect(() => {
    const player = radio(set);
    engine.current = player;
    return () => player.destroy();
  }, []);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setIntro(false);
      return;
    }
    const timer = window.setTimeout(() => setIntro(false), 4000);
    return () => window.clearTimeout(timer);
  }, []);
  const wake = useScreenWakeLock(on);
  const duration = live?.durationMs || 0;
  const action = on ? "Pause" : live ? "Listen live" : "Retry";
  const [volume, setVolume] = useState(90);
  const position = Math.min(duration, elapsed);
  function easeDotsTo(element: HTMLElement, targetX: number, targetY: number) {
    dotsElement.current = element;
    dotsTarget.current = targetX;
    dotsTargetY.current = targetY;
    if (dotsFrame.current !== null) return;
    dotsLastTime.current = performance.now();
    const animate = (now: number) => {
      const factor = 1 - Math.exp(-(now - dotsLastTime.current) / 90);
      dotsLastTime.current = now;
      dotsCurrent.current += (dotsTarget.current - dotsCurrent.current) * factor;
      dotsCurrentY.current += (dotsTargetY.current - dotsCurrentY.current) * factor;
      dotsElement.current?.style.setProperty("--dots-x", `${dotsCurrent.current}px`);
      dotsElement.current?.style.setProperty("--dots-y", `${dotsCurrentY.current}px`);
      if (Math.hypot(
        dotsTarget.current - dotsCurrent.current,
        dotsTargetY.current - dotsCurrentY.current,
      ) < 0.05) {
        dotsCurrent.current = dotsTarget.current;
        dotsCurrentY.current = dotsTargetY.current;
        dotsElement.current?.style.setProperty("--dots-x", `${dotsCurrent.current}px`);
        dotsElement.current?.style.setProperty("--dots-y", `${dotsCurrentY.current}px`);
        dotsFrame.current = null;
        return;
      }
      dotsFrame.current = requestAnimationFrame(animate);
    };
    dotsFrame.current = requestAnimationFrame(animate);
  }
  return (
    <main className={"station" + (intro ? " intro" : "")} data-panel={panel}
      onKeyDown={event => {
        if (event.key === "Escape") setPanel("radio");
      }}
      onPointerMove={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const spacing = Number.parseFloat(
          getComputedStyle(event.currentTarget).getPropertyValue("--dot-spacing"),
        );
        const amount = 0.5 - (event.clientX - bounds.left) / bounds.width;
        const amountY = 0.5 - (event.clientY - bounds.top) / bounds.height;
        easeDotsTo(event.currentTarget, amount * spacing / 2, amountY * spacing / 2);
      }}
      onPointerLeave={event => easeDotsTo(event.currentTarget, 0, 0)}>
      <video ref={wake.video} src="/awake.mp4" muted playsInline loop preload="none"
        disablePictureInPicture aria-hidden="true" width="2" height="2"
        style={{ position: "fixed", top: 0, left: 0, pointerEvents: "none" }} />
      {wake.status && <output style={{ position: "fixed", top: 40, color: "white", fontSize: 13 }}>{wake.status}</output>}
      <header className="masthead">
        <button aria-label={panel === "chat" ? "Close chat" : "Open chat"} aria-expanded={panel === "chat"}
          aria-controls="station-chat" onClick={() => setPanel(panel === "chat" ? "radio" : "chat")}>
          {panel === "chat" ? <HiXMark size={26} /> : "[CHAT]"}
        </button>
        <Wordmark />
        <button aria-label={panel === "info" ? "Close info" : "Open info"} aria-expanded={panel === "info"}
          aria-controls="station-info" onClick={() => setPanel(panel === "info" ? "radio" : "info")}>
          {panel === "info" ? <HiXMark size={26} /> : "[ABOUT]"}
        </button>
      </header>
      <aside id="station-chat" className="side chat" aria-label="Chat preview">
        <ChatPreview />
      </aside>
      <section className="player" aria-label="Radio player">
        <div className="skyline-frame">
          <img className="skyline" src="/img/skyline.jpg" alt="" />
          <AtlantaTime />
        </div>
        <div className="art">
          <div className={on && status === "Listening" ? "disc playing" : "disc"}>
            <div className="disc-rotator">
              <img src={disc.src} alt="" />
              <DiscArtwork artwork={live?.artwork} />
            </div>
          </div>
        </div>
        <div className="controls">
          <div className="row channel">
            <ChannelName />
            {live && <LiveBadge />}
          </div>
          <div className="track">
            <h2 data-selectable={!!live?.title}>{live?.title ? displayName(live.title) : "Union FM"}</h2>
            <p data-selectable={!!live?.artist}>{live?.artist ? displayName(live.artist) : status}</p>
            {live && (
              <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(live.artist + " " + live.title)}`}
                target="_blank" rel="noopener noreferrer" aria-label="Find track on YouTube">
                <HiArrowRight size={22} aria-hidden="true" />
              </a>
            )}
          </div>
          <progress aria-label="Track progress" value={position} max={duration || 1} />
          <div className="row times">
            <span>{clock(position)}</span>
            <span>−{clock(duration - position)}</span>
          </div>
          <button aria-label={action} title={status} onClick={() => {
            if (live && !on) wake.startFallback();
            engine.current?.toggle();
          }}>
            {on ? <GiPauseButton size={36} aria-hidden="true" /> : <HiPlay size={42} aria-hidden="true" />}
          </button>
          <div className="volume">
            <HiVolumeOff size={18} aria-hidden="true" />
            <div className="slider" style={{ "--volume": volume + "%" } as CSSProperties}>
              <input aria-label="Volume" type="range" value={volume}
                onChange={(e) => {
                  setVolume(+e.target.value);
                  engine.current?.volume(+e.target.value / 100);
                }} />
            </div>
            <HiVolumeUp size={18} aria-hidden="true" />
          </div>
          <div role="status">
            {live && !["Listening", "Ready to listen"].includes(status) ? status :
              live?.recommendedBy && <>Submitted by <a target="_blank" rel="noopener noreferrer"
                href={`https://www.instagram.com/${encodeURIComponent(live.recommendedBy)}/`}
                aria-label={`@${live.recommendedBy} on Instagram`}>
                <FiAtSign size="0.84em" aria-hidden="true" /><span>{live.recommendedBy}</span>
              </a></>}
          </div>
        </div>
      </section>
      <aside id="station-info" className="side info" aria-label="Project information">
        <div className="info-scroll">
          <h2 className="strip"><span>[ </span>about<span> ]</span></h2>
          <p>this is a simple project to build my own radio station. i love music to the point where i wanted to have my own radio station. union fm is a place to share the tracks you keep coming back to, find something new, and let the music play without a fixed format.</p>
          <h2 className="strip"><span>[ </span>contributors<span> ]</span></h2>
          <div className="contributor-pills" aria-label="Song contributors">
            {contributorNames.map(name => (
              <a className="contributor-pill" key={name}
                href={`https://www.instagram.com/${encodeURIComponent(name)}/`}
                target="_blank" rel="noopener noreferrer" aria-label={`@${name} on Instagram`}>
                <FiAtSign size="0.9em" aria-hidden="true" />{name}
              </a>
            ))}
            {previewContributors.map(name => (
              <span className="contributor-pill" key={`preview-${name}`}>
                <FiAtSign size="0.9em" aria-hidden="true" />{name}
              </span>
            ))}
          </div>
          <h2 className="strip"><span>[ </span>editor’s picks<span> ]</span></h2>
          <div className="editor-picks" aria-label="Editor’s picks">
            {Array.from({ length: 10 }, (_, index) => {
              const album = editorAlbums[index];
              return album ? (
                <a className="pick-cover" key={album[0]} href={album[1]} target="_blank"
                  rel="noopener noreferrer" aria-label={album[0]} title={album[0]}>
                  <img src={album[2]} alt={album[0]} loading="lazy" />
                </a>
              ) : <div className="pick-cover" key={index} aria-label="Album pick coming soon" />;
            })}
          </div>
        </div>
        <section className="advertisement">
          <h2 className="strip"><span>[ </span>advertisement<span> ]</span></h2>
          <a href="https://xyz.japroz.me" target="_blank" rel="noopener noreferrer"
            aria-label="Visit xyz.japroz.me">
            <img src="/img/ad.png" alt="" />
          </a>
        </section>
      </aside>
    </main>
  );
}
