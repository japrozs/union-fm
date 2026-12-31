export type Inline = string
  | { type: "link"; url: string; label: string }
  | { type: "code"; text: string }
  | { type: "emote"; name: string; value: string; sticker?: boolean }
  | { type: "strong" | "em" | "u" | "s"; children: Inline[] };

export function linkUrl(input: string) {
  const text = input.trim();
  if (!text || /[\s\u0000-\u001f]/.test(text)) return;
  try {
    const url = new URL(/^www\./i.test(text) ? "https://" + text : text);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

const marks = { "**": "strong", "__": "u", "~~": "s", "*": "em", "_": "em" } as const;
const emotes: Record<string, { value: string; sticker?: boolean }> = {
  pepe: { value: "PEPE", sticker: true },
  frog: { value: "🐸" },
  pog: { value: "🤯" },
  heart: { value: "❤️" },
  laugh: { value: "😂" },
  fire: { value: "🔥" },
  onair: { value: "ON AIR", sticker: true },
  rewind: { value: "REWIND", sticker: true },
  "10-10": { value: "10/10", sticker: true },
  bigtune: { value: "BIG TUNE", sticker: true },
  again: { value: "AGAIN!", sticker: true },
  noskips: { value: "NO SKIPS", sticker: true },
};

// Parse only the supported inline notation. All other input stays plain text.
export function formatChat(text: string): Inline[] {
  type Frame = { mark: keyof typeof marks; children: Inline[] };
  const output: Inline[] = [];
  const stack: Frame[] = [];
  const current = () => stack.at(-1)?.children ?? output;
  let pos = 0;
  while (pos < text.length) {
    const rest = text.slice(pos);
    const closing = stack.at(-1);
    const nestedBold = closing?.mark === "*" && rest.startsWith("**") && !rest.startsWith("***");
    if (closing && !nestedBold && rest.startsWith(closing.mark)) {
      stack.pop();
      current().push({ type: marks[closing.mark], children: closing.children });
      pos += closing.mark.length;
      continue;
    }
    const code = /^`([^`\n]+)`/.exec(rest);
    if (code) {
      current().push({ type: "code", text: code[1] });
      pos += code[0].length;
      continue;
    }
    const emote = /^:([a-z0-9_-]+):/i.exec(rest);
    const emoteValue = emote && emotes[emote[1].toLowerCase()];
    if (emote && emoteValue) {
      current().push({ type: "emote", name: emote[1], ...emoteValue });
      pos += emote[0].length;
      continue;
    }
    const named = /^\[([^\]\n]+)\]\(([^\s)]+)\)/.exec(rest);
    let bare = /^(?:https?:\/\/|www\.)[^\s<>"`*]+/i.exec(rest)?.[0].replace(/[.,!?;:)]+$/, "");
    if (bare && closing && bare.endsWith(closing.mark)) bare = bare.slice(0, -closing.mark.length);
    const address = named?.[2] ?? bare;
    const url = address && linkUrl(address);
    if (url && address) {
      current().push({ type: "link", label: named?.[1] ?? address, url });
      pos += named?.[0].length ?? address.length;
      continue;
    }
    const mark = (Object.keys(marks) as Frame["mark"][]).find(m => rest.startsWith(m));
    if (mark && stack.length < 8 && !/\s/.test(rest[mark.length] ?? " ") &&
        !(mark === "_" && /\w/.test(text[pos - 1] ?? ""))) {
      stack.push({ mark, children: [] });
      pos += mark.length;
    } else {
      const parts = current();
      if (typeof parts.at(-1) === "string") parts[parts.length - 1] += text[pos];
      else parts.push(text[pos]);
      pos++;
    }
  }
  while (stack.length) {
    const frame = stack.pop()!;
    current().push(frame.mark, ...frame.children);
  }
  return output;
}
