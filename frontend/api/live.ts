import type { Broadcast } from "../../shared/station";
export const api = process.env.NODE_ENV === "development"
  ? ""
  : process.env.NEXT_PUBLIC_STATION_API || "https://union-fm-api.sainijaproz.workers.dev";
export class RateLimitError extends Error {}
export async function sample() {
  const before = performance.now();
  const response = await fetch(api + "/api/live", {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const midpoint = (before + performance.now()) / 2;
  if (response.status === 429) throw new RateLimitError("Too many requests · retrying in a minute");
  if (!response.ok) throw Error(response.status === 503 ? "Library unavailable · check sync and server logs" : "Station error " + response.status);
  const live: Broadcast = await response.json();
  if (!live?.id || !Number.isFinite(live.now) || !Number.isFinite(live.start) || !(live.durationMs > 0))
    throw Error("Invalid station response");
  return { live, offset: live.now - midpoint };
}
