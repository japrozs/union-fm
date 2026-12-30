import { api, sample, RateLimitError } from "../api/live";
import type { Broadcast } from "../../shared/station";
export type State = {
  live?: Broadcast;
  elapsed: number;
  on: boolean;
  status: string;
};
export function radio(render: (s: State) => void) {
  const audio = new Audio();
  audio.crossOrigin = "anonymous";
  let context: AudioContext | undefined,
    gain: GainNode | undefined,
    volume = 0.9;
  audio.volume = volume;
  let live: Broadcast | undefined,
    offset = 0,
    on = false,
    dead = false,
    busy = false,
    source = "",
    next = 0,
    limitedUntil = 0,
    retry = 0,
    problem = "";
  const session = navigator.mediaSession;
  const elapsed = () => performance.now() + offset - (live?.start || 0);
  function display() {
    if (!dead)
      render({
        live,
        elapsed: Math.max(0, elapsed()),
        on,
        status: problem
          ? problem
          : !live
            ? "Connecting"
            : !on
              ? "Ready to listen"
              : audio.paused || audio.readyState < 3
                ? "Tuning in"
                : "Listening",
      });
  }
  function align() {
    if (
      !source ||
      !live ||
      !on ||
      audio.readyState < 1 ||
      elapsed() >= live.durationMs
    )
      return;
    const target = Math.max(0, elapsed() / 1000);
    if (Math.abs(audio.currentTime - target) > 0.65 && !audio.seeking)
      audio.currentTime = target;
    audio.muted = false;
  }
  function stop() {
    on = false;
    audio.pause();
    if (session) session.playbackState = "paused";
    display();
  }
  function fail() {
    problem = "Audio unavailable · retrying";
    source = "";
    retry = performance.now() + 3000;
    next = retry;
    display();
  }
  function play() {
    if (!live || !on || elapsed() >= live.durationMs) return;
    const id = live.id + "/" + live.start;
    if (source !== id) {
      source = id;
      audio.muted = true;
      audio.src = api + "/api/audio/" + live.id;
    }
    align();
    if (audio.paused)
      audio.play().catch((e) => {
        if (dead || !on || source !== id || e.name === "AbortError") return;
        if (e.name === "NotAllowedError") stop();
        else fail();
      });
  }
  async function refresh() {
    if (dead || busy || performance.now() < limitedUntil) return;
    busy = true;
    try {
      const result = await sample();
      if (dead) return;
      problem = "";
      offset = result.offset;
      const changed =
        live?.start !== result.live.start ||
        live?.version !== result.live.version;
      live = result.live;
      if (changed && session && typeof MediaMetadata !== "undefined") {
        session.metadata = new MediaMetadata({
          title: live.title,
          artist: live.artist,
          album: live.album || "UNION FM",
          artwork: [{ src: live.artwork || "/union.svg" }],
        });
      }
      next = performance.now() + 30000;
      retry = 0;
      play();
    } catch (error) {
      problem = error instanceof TypeError || error instanceof DOMException
        ? "Station unreachable"
        : error instanceof Error ? error.message : "Station unavailable";
      if (live && elapsed() >= live.durationMs) live = undefined;
      if (error instanceof RateLimitError) limitedUntil = performance.now() + 60000;
      retry = next = Math.max(limitedUntil, performance.now() + 5000);
    } finally {
      busy = false;
      display();
    }
  }
  function start() {
    if (!live) return;
    on = true;
    if (!context && window.AudioContext) {
      context = new AudioContext();
      audio.volume = 1;
      gain = context.createGain();
      context
        .createMediaElementSource(audio)
        .connect(gain)
        .connect(context.destination);
      gain.gain.value = volume;
    }
    void context?.resume();
    if (session) session.playbackState = "playing";
    play();
    void refresh();
    display();
  }
  audio.onloadedmetadata = align;
  audio.onpause = audio.onwaiting = display;
  audio.onplaying = () => {
    align();
    if (session) session.playbackState = "playing";
    display();
  };
  audio.onerror = fail;
  audio.onended = () => void refresh();
  const wake = () => {
    if (!document.hidden) void refresh();
  };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  if (session) {
    session.setActionHandler("play", start);
    session.setActionHandler("pause", stop);
    session.setActionHandler("stop", stop);
  }
  void refresh();
  const timer = setInterval(() => {
    const now = performance.now();
    if (
      now >= retry &&
      (now >= next || (live && elapsed() >= live.durationMs))
    ) {
      if (live && elapsed() >= live.durationMs) audio.pause();
      void refresh();
    } else if (on && !audio.paused) align();
    display();
  }, 500);
  return {
    toggle: () => (on ? stop() : live ? start() : refresh()),
    volume: (v: number) => {
      volume = v;
      if (gain) gain.gain.setTargetAtTime(v, context!.currentTime, 0.015);
      else if (!window.AudioContext) audio.volume = v;
    },
    destroy() {
      dead = true;
      on = false;
      clearInterval(timer);
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      void context?.close();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      if (session) {
        session.setActionHandler("play", null);
        session.setActionHandler("pause", null);
        session.setActionHandler("stop", null);
        session.metadata = null;
      }
    },
  };
}
