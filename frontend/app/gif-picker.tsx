"use client";

import { useEffect, useRef, useState } from "react";
import { FiSearch } from "react-icons/fi";

const key = process.env.NEXT_PUBLIC_GIPHY_API_KEY;

export function LoopingVideo({ src, label, className }: { src: string; label: string; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!("IntersectionObserver" in window)) {
      void video.play().catch(() => {});
      return () => video.pause();
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void video.play().catch(() => {});
      else video.pause();
    }, { rootMargin: "32px", threshold: 0.05 });
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
    };
  }, []);

  return <video ref={ref} className={className} src={src} aria-label={label}
    muted loop playsInline preload="none" />;
}

type Result = {
  id: string;
  title: string;
  alt_text?: string;
  images: { fixed_width: { url: string; mp4?: string }; fixed_width_small: { url: string; mp4?: string } };
};

export function GifPicker({ choose }: { choose: (src: string, label: string, format?: "mp4") => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const search = query.trim();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ api_key: key, rating: "pg-13", limit: "24" });
      if (search) params.set("q", search);
      try {
        const response = await fetch(
          "https://api.giphy.com/v1/gifs/" + (search ? "search" : "trending") + "?" + params,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!response.ok) throw new Error();
        const { data } = await response.json();
        if (!Array.isArray(data)) throw new Error();
        if (controller.signal.aborted) return;
        setResults(data);
        setStatus("ready");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, search ? 350 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  return <>
    {!key && <div role="status">GIPHY search is not configured.</div>}
    {key && <>
      <div className="gif-search">
        <FiSearch aria-hidden="true" />
        <input type="search" aria-label="Search GIPHY" placeholder="Search GIFs…" maxLength={50}
          value={query} onChange={event => {
            if (event.target.value.trim() !== search) setStatus("loading");
            setQuery(event.target.value);
          }} onKeyDown={event => {
            if (event.key === "Enter") event.preventDefault();
          }} />
      </div>
      <div className="gif-source">
        <span>{search ? "Results" : "Trending"}</span>
        <a href="https://giphy.com/" target="_blank" rel="noopener noreferrer">Powered By GIPHY</a>
      </div>
      <div role="status">
        {status === "loading" ? "Loading GIFs…" : status === "error" ? "GIPHY unavailable. Try again or choose a file." :
          !results.length ? "No GIFs found. Try another search." : null}
      </div>
    </>}
    <div className="choices gif">
      {key && status === "ready" && results.map(item => {
        const label = item.alt_text || item.title || "GIPHY GIF";
        const preview = item.images.fixed_width_small.mp4;
        const video = item.images.fixed_width.mp4;
        return <button type="button" key={item.id} onClick={() =>
          choose(video || item.images.fixed_width.url, label, video ? "mp4" : undefined)}>
          {preview ? <LoopingVideo className="chat-gif" src={preview} label={label} /> :
            <img className="chat-gif" loading="lazy" src={item.images.fixed_width_small.url} alt={label} />}
        </button>;
      })}
    </div>
  </>;
}
