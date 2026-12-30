import { useEffect, useRef, useState } from "react";

function playFallback(video: HTMLVideoElement | null) {
  if (!video || !video.paused || document.hidden) return;
  video.muted = true;
  void video.play().catch(error => {
    if (error.name !== "AbortError") console.warn("Screen wake fallback unavailable", error);
  });
}

export function useScreenWakeLock(listening: boolean) {
  const [status, setStatus] = useState("");
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const fallback = video.current;
    const mobile = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
    const debug = new URLSearchParams(location.search).has("wake");
    const report = (message: string) => {
      if (debug && !disposed) setStatus(message);
    };
    let disposed = false;
    if (!listening && !mobile) {
      report("Idle");
      fallback?.pause();
      return;
    }

    let lock: WakeLockSentinel | undefined;
    let pending = false;
    let retry: number | undefined;

    function release() {
      window.clearTimeout(retry);
      fallback?.pause();
      lock?.removeEventListener("release", onRelease);
      void lock?.release();
      lock = undefined;
    }

    function onRelease() {
      report("Wake lock released");
      lock = undefined;
      if (!disposed && !document.hidden) retry = window.setTimeout(sync, 2000);
    }

    async function sync() {
      if (disposed) return;
      if (document.hidden) return release();
      if (!navigator.wakeLock) {
        report(window.isSecureContext ? "Wake lock unsupported" : "Wake lock needs HTTPS");
        if (listening) playFallback(fallback);
        return;
      }
      if (pending || (lock && !lock.released)) return;

      pending = true;
      try {
        const acquired = await navigator.wakeLock.request("screen");
        if (disposed || document.hidden) {
          await acquired.release();
        } else {
          lock = acquired;
          report("Screen wake lock active");
          lock.addEventListener("release", onRelease, { once: true });
        }
      } catch (error) {
        report("Wake lock denied by browser");
        console.warn("Screen wake lock unavailable", error);
      } finally {
        pending = false;
      }
    }

    // Retry on a normal interaction if the browser required user activation.
    void sync();
    document.addEventListener("pointerup", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      disposed = true;
      document.removeEventListener("pointerup", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
      release();
    };
  }, [listening]);

  // Safari may require video playback to start directly inside the Play tap.
  function startFallback() {
    if (!navigator.wakeLock) playFallback(video.current);
  }

  return { video, startFallback, status };
}
