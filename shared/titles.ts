function stripVideoLabel(value: string) {
  return value
    .replace(
      /(?:[\s|–—(\[\-]+(?:(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?(?:\s+video)?|visuali[sz]er)|hd|4k|hq)[)\]]*)+\s*$/i,
      "",
    )
    .trim();
}

const comparable = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// Keep meaningful subtitles and mix names unless the prefix identifies an artist.
export function cleanTags(info: { title?: string; artist?: string; album?: string }) {
  const raw = info.title;
  if (!raw) return info;
  const cleaned = stripVideoLabel(raw) || raw;
  const match = /^(.+?)\s+[-–—]\s+(.+)$/.exec(cleaned);
  let title = cleaned;
  let artist = info.artist;
  if (match) {
    const [, prefix, song] = match;
    const credits = prefix.split(/\s+(?:x|&|feat\.?|ft\.?)\s+/i);
    const matchesArtist = artist && [prefix, ...credits].some(
      name => comparable(name) === comparable(artist!),
    );
    if (matchesArtist || cleaned !== raw.trim()) {
      title = song;
      if (matchesArtist || !artist || artist === "Unknown artist") artist = prefix;
    }
  }
  if (title === raw) return info;
  const duplicate = info.album &&
    comparable(stripVideoLabel(info.album)) === comparable(cleaned);
  return { ...info, title, artist, ...(duplicate ? { album: undefined } : {}) };
}

export { stripVideoLabel };
