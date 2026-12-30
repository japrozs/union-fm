import type { NextConfig } from "next";

const config: NextConfig = {
  allowedDevOrigins: ["172.16.7.187"],
  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];

    // Keep the station on loopback while serving metadata and audio to LAN clients.
    const station = process.env.NEXT_PUBLIC_STATION_API ||
      "https://union-fm-api.sainijaproz.workers.dev";
    return ["/api/live", "/api/contributors", "/api/audio/:id", "/api/admin/login", "/api/admin/playlist", "/api/admin/library"].map(source => ({
      source,
      destination: station + source,
    }));
  },
};

export default config;
