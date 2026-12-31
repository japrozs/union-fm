"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HiArrowRight, HiOutlineAtSymbol, HiOutlineGif } from "react-icons/hi2";
import { FiSmile, FiUpload, FiX } from "react-icons/fi";
import { LuSticker } from "react-icons/lu";
import { GifPicker, LoopingVideo } from "./gif-picker";
import { formatChat, linkUrl, type Inline } from "../../shared/chat-format";
import {
	chatIsConfigured,
	loadChatMessages,
	mergeChatMessages,
	sendChatMessage,
	subscribeToChat,
	type ChatAttachment,
	type ChatMessage,
} from "./supabase-chat";

type Attachment = ChatAttachment;
type Message = ChatMessage;
type Panel = "emoji" | "gif" | "sticker" | "link";

const stickers = [
	"ON AIR",
	"REWIND",
	"10/10",
	"BIG TUNE",
	"AGAIN!",
	"NO SKIPS",
];
const emojis =
	"🔥 ❤️ 😂 😭 🫶 💀 😮‍💨 🤯 🥹 😎 🤩 🥳 😍 🤝 👀 💯 💿 🎧 🎶 🎤 🪩 🔊 📻 🎹 🕺 💃 🚀 🫡 🖤 💚 💜 💫 👏 🙌 🤌 🤘 👍 👎 🐐 🌊 🎸 🥁 🎵 📀 🤍 ⭐ 🫠 ✨".split(
		" ",
	);
// https://ascii.co.uk/art/advise · https://ascii.artwoc.com/a/advise/
const welcomeArt = [
	"                               .-,.-'')     ",
	"                              / / `  /",
	"                             (-'   .' \  _...__",
	"                             \\    / `> )'      `--.__",
	"                              \\ ,/     )         -._ `.",
	"                             /  / _/  /             `.)",
	"                             \\_/L/ \\_(.      .        `-.",
	"                     _               \\        \\          `-",
	"                     \\`.            __\\        |  .        `.",
	"                      \\\\\\        .--\\  \\:      J /    -.     .",
	"             ._______  \\\\\\      /  _.\\ _J.-----.=-'           \\",
	"             \\ ------`\\ .-.    /./// .'        /\\    _         L",
	"              `-------_( (dk, </ ``  (        (  .--'          :",
	"                       `-.-/\\       _\\     \\   \\  \\            |",
	"                        __)|   .---'  \\    '`-._\\              |       u:fm",
	'      _______________   L `"`-(        \\       \\/`-           /  _____ ... _',
	"                        \\-     \\     __.\\      /             /",
	"            ____.-.___  (`--^--)_\\_-'    \\    (           __/`\\",
	"          _(__.--.____/  \\\\  /  \\`       _\\.   \\_________/...::: ___",
	"         (_____----\\_____ \\\\__.        ___ \\.       \\ -'--.____) _______",
	"                           ) (          _ _..\\...:::|_____________________",
	"                           |\\\\`    .-----'.\\\\       (______________________",
	"                                   \\._______.---:.__]___________________",
	"                                             __________________",
	"                                                 _______",
].join("\n");

const twitchColors = [
	"Blue",
	"BlueViolet",
	"CadetBlue",
	"Chocolate",
	"Coral",
	"DodgerBlue",
	"FireBrick",
	"GoldenRod",
	"Green",
	"HotPink",
	"OrangeRed",
	"Red",
	"SeaGreen",
	"SpringGreen",
	"YellowGreen",
];

function renderText(parts: Inline[]): ReactNode {
	return parts.map((part, index) => {
		if (typeof part === "string") {
			const parsed = formatChat(part);
			return parsed.length === 1 && parsed[0] === part
				? part
				: <span key={index}>{renderText(parsed)}</span>;
		}
		if (part.type === "link")
			return (
				<a
					key={index}
					href={part.url}
					title={part.url}
					target="_blank"
					rel="noopener noreferrer nofollow ugc"
				>
					{part.label}
				</a>
			);
		if (part.type === "code") return <code key={index}>{part.text}</code>;
		if (part.type === "emote" && part.name === "pepe")
			return (
				<img
					className="chat-pepe-emote"
					key={index}
					src="https://media1.giphy.com/media/v1.Y2lkPTc5MGI3NjExbmJ6aGdnaDVseXFkMW00MW1hejBjdzZoeHNtZmZkOWs3a3ZwNXRvNSZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/68587FS8yk15nAkCu9/giphy.gif"
					alt="Pepe the Frog"
					title=":pepe:"
				/>
			);
		if (part.type === "emote")
			return part.sticker ? (
				<span className="chat-inline-sticker" key={index} title={`:${part.name}:`}>
					{part.value}
				</span>
			) : (
				<span className="chat-inline-emote" key={index} title={`:${part.name}:`}>
					{part.value}
				</span>
			);
		const Tag = part.type;
		return <Tag key={index}>{renderText(part.children)}</Tag>;
	});
}

function Media({ item, inline = false }: { item: Attachment; inline?: boolean }) {
	const className = inline ? "chat-gif chat-gif-inline" : "chat-gif";
	return item.type === "gif" ? (
		item.format === "mp4" || /\.mp4(?:[?#]|$)/i.test(item.src) ? (
			<LoopingVideo className={className} src={item.src} label={item.label} />
		) : <img className={className} src={item.src} alt={item.label} />
	) : (
		<span
			className="chat-sticker"
			data-design={stickers.indexOf(item.label)}
		>
			{item.label}
		</span>
	);
}

export function ChatPreview() {
	const colors = useRef(new Map<string, string>());
	const sentAt = useRef<number[]>([]);
	const sending = useRef(false);
	const [messages, setMessages] = useState<Message[]>([]);
	const [chatStatus, setChatStatus] = useState(
		chatIsConfigured ? "Connecting to chat…" : "Supabase chat is not configured.",
	);
	const [draft, setDraft] = useState("");
	const [panel, setPanel] = useState<Panel>();
	const [attachment, setAttachment] = useState<Attachment>();
	const [error, setError] = useState("");
	const feed = useRef<HTMLDivElement>(null);
	const stickToBottom = useRef(true);
	const editor = useRef<HTMLTextAreaElement>(null);
	const upload = useRef<HTMLInputElement>(null);
	const address = useRef<HTMLInputElement>(null);
	const selection = useRef([0, 0]);
	const action = /^\/me\s+\S/i.test(draft);
	const formatted = useMemo(
		() => formatChat(action ? draft.slice(4) : draft),
		[draft, action],
	);
	const hasFormatting = formatted.some((part) => typeof part !== "string");

	useEffect(() => {
		if (!chatIsConfigured) return;
		let active = true;
		const arrivedAt = new Date().toISOString();
		const unsubscribe = subscribeToChat(
			arrivedAt,
			(message) => setMessages((current) => mergeChatMessages(current, [message])),
			setChatStatus,
		);
		loadChatMessages(arrivedAt)
			.then((loaded) => {
				if (active) setMessages((current) => mergeChatMessages(current, loaded));
			})
			.catch(() => {
				if (active) setChatStatus("Chat database setup needs checking in Supabase.");
			});
		return () => {
			active = false;
			unsubscribe();
		};
	}, []);

	useEffect(() => {
		if (!stickToBottom.current || messages.length === 0) return;
		const frame = requestAnimationFrame(() => {
			if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
		});
		return () => cancelAnimationFrame(frame);
	}, [messages]);

	function replace(
		value: string,
		start: number,
		end: number,
		left = value.length,
		right = left,
	) {
		const text = draft.slice(0, start) + value + draft.slice(end);
		if (text.length > 500)
			return setError("Messages can contain up to 500 characters.");
		setError("");
		setDraft(text);
		requestAnimationFrame(() => {
			editor.current?.focus();
			editor.current?.setSelectionRange(start + left, start + right);
		});
	}

	function wrap(mark: string) {
		const { selectionStart: a, selectionEnd: b } = editor.current!;
		const text = draft.slice(a, b);
		const boldOnly =
			mark === "*" && draft.slice(0, a).match(/[*]+$/)?.[0].length === 2;
		if (
			!boldOnly &&
			a >= mark.length &&
			draft.slice(a - mark.length, a) === mark &&
			draft.startsWith(mark, b)
		) {
			replace(text, a - mark.length, b + mark.length, 0, text.length);
		} else {
			replace(
				mark + text + mark,
				a,
				b,
				mark.length,
				mark.length + text.length,
			);
		}
	}

	function toggle(next: Panel) {
		setError("");
		if (next === "link")
			selection.current = [
				editor.current!.selectionStart,
				editor.current!.selectionEnd,
			];
		setPanel(panel === next ? undefined : next);
	}

	function addLink() {
		const url = linkUrl(address.current!.value);
		if (!url) return setError("Enter an http:// or https:// link.");
		const [a, b] = selection.current;
		const label = draft.slice(a, b);
		replace(
			label ? "[" + label + "](" + url.replaceAll(")", "%29") + ")" : url,
			a,
			b,
		);
		setPanel(undefined);
	}

	function attach(item: Attachment) {
		setAttachment(item);
		setPanel(undefined);
		setError("");
	}

	function readGif(file: File) {
		if (file.type !== "image/gif" || file.size > 4 * 1024 * 1024)
			return setError("Choose a GIF up to 4 MB.");
		const reader = new FileReader();
		reader.onload = () =>
			attach({
				type: "gif",
				src: String(reader.result),
				label: file.name,
			});
		reader.onerror = () => setError("Could not read the GIF.");
		reader.readAsDataURL(file);
	}

	return (
		<>
			<h2 className="strip"><span>[ </span>live chat<span> ]</span></h2>
			<div
				className="chat-feed"
				role="log"
				aria-label="Local chat preview"
				ref={feed}
				onScroll={() => {
					const element = feed.current;
					if (element) {
						stickToBottom.current =
							element.scrollHeight - element.scrollTop - element.clientHeight < 80;
					}
				}}
			>
				<div className="chat-welcome">
					<pre aria-hidden="true">{welcomeArt}</pre>
					<div>[[[[ Be polite, don't spam, etc. ]]]]</div>
					<div>
						Protip: You can send emotes like: /me does a thing
					</div>
				</div>
				{messages.map(({ id, name, color, action, text, attachment }) => {
					const hasText = text.length > 0;
					return (
						<div className="chat-message" key={id}>
							{attachment && !hasText ? (
								<span className="chat-message-media-only"><strong style={{ color }}>{name}</strong><Media item={attachment} inline /></span>
							) : <>
								<strong style={{ color }}>{name}</strong>
								{hasText && (action ? (
									<em style={{ color }}> {renderText(text)}</em>
								) : (
									<>: {renderText(text)}</>
								))}
								{attachment && <Media item={attachment} />}
							</>}
						</div>
					);
				})}
			</div>
			<form
				className="composer"
				onKeyDown={(event) => {
					if (event.key === "Escape" && panel) {
						event.stopPropagation();
						setPanel(undefined);
						setError("");
						editor.current?.focus();
					}
				}}
				onSubmit={async (event) => {
					event.preventDefault();
					if (panel === "link") return addLink();
					if (!draft.trim() && !attachment) return;
					if (sending.current) return;
					const now = Date.now();
					const recent = sentAt.current.filter(time => now - time < 10_000);
					if (recent.length >= 5) {
						setError("Chat limit reached. Wait a few seconds before sending again.");
						return;
					}
					if (recent.length && now - recent[recent.length - 1] < 2_000) {
						setError("Please wait 2 seconds between messages.");
						return;
					}
					const fields = new FormData(event.currentTarget);
					const name =
						String(fields.get("name")).trim().replace(/^@+/, "") ||
						"guest";
					const id = name.toLowerCase();
					const color =
						colors.current.get(id) ??
						twitchColors[
							Math.floor(Math.random() * twitchColors.length)
						];
					colors.current.set(id, color);
					sending.current = true;
					try {
						const body = action ? draft.trim().replace(/^\/me\s+/i, "") : draft.trim();
						const saved = await sendChatMessage({
							name,
							color,
							message: body,
							action,
							attachment,
						});
						setMessages((old) => mergeChatMessages(old, [saved]));
						sentAt.current = [...recent, Date.now()];
					} catch (sendError) {
						setError(sendError instanceof Error ? sendError.message : "Could not send message.");
						return;
					} finally {
						sending.current = false;
					}
					setDraft("");
					setPanel(undefined);
					setAttachment(undefined);
					setError("");
					editor.current?.focus();
				}}
			>
				{panel && (
					<div className="chat-picker">
						<div className="row">
							<strong>
								{
									{
										emoji: "emoji",
										gif: "GIFs",
										sticker: "stickers",
										link: "insert link",
									}[panel]
								}
							</strong>
							<button
								type="button"
								aria-label="Close picker"
								onClick={() => toggle(panel)}
							>
								<FiX />
							</button>
						</div>
						{panel === "link" ? (
							<div className="row">
								<input
									ref={address}
									autoFocus
									aria-label="Link URL"
									placeholder="https://"
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											addLink();
										}
									}}
								/>
								<button type="button" onClick={addLink}>
									Add
								</button>
							</div>
						) : panel === "gif" ? (
							<GifPicker
				choose={(src, label, format) =>
					attach({ type: "gif", src, label, format })
								}
							/>
						) : (
							<div className={"choices " + panel}>
								{panel === "emoji" &&
									emojis.map((symbol) => (
										<button
											type="button"
											key={symbol}
											onClick={() =>
												replace(
													symbol,
													editor.current!
														.selectionStart,
													editor.current!
														.selectionEnd,
												)
											}
										>
											{symbol}
										</button>
									))}
								{panel === "sticker" &&
									stickers.map((label) => (
										<button
											type="button"
											key={label}
											onClick={() =>
												attach({
													type: "sticker",
													label,
												})
											}
										>
											<Media
												item={{
													type: "sticker",
													label,
												}}
											/>
										</button>
									))}
							</div>
						)}
						{panel === "gif" && (
							<button
								type="button"
								className="upload"
								onClick={() => upload.current?.click()}
							>
								<FiUpload /> Choose a GIF
							</button>
						)}
					</div>
				)}
				<input
					hidden
					type="file"
					accept="image/gif"
					ref={upload}
					onChange={(e) => {
						const file = e.target.files?.[0];
						if (file) readGif(file);
						e.target.value = "";
					}}
				/>
				<small>{chatStatus}</small>
				<label>
					<HiOutlineAtSymbol size={18} aria-hidden="true" />
					<input
						name="name"
						aria-label="Chat name"
						placeholder="guest"
						maxLength={24}
						autoComplete="off"
					/>
				</label>
				{attachment && (
					<div className="chat-attachment">
						<Media item={attachment} />
						<button
							type="button"
							aria-label="Remove attachment"
							onClick={() => setAttachment(undefined)}
						>
							<FiX />
						</button>
					</div>
				)}
				{hasFormatting && (
					<div className="chat-draft">{renderText(formatted)}</div>
				)}
				<div className="row">
					<div
						className="chat-tools"
						role="group"
						aria-label="Message media"
						onMouseDown={(e) => e.preventDefault()}
					>
						{(["emoji", "gif", "sticker"] as const).map((kind) => (
							<button
								key={kind}
								type="button"
								aria-label={kind}
								title={kind}
								aria-expanded={panel === kind}
								onClick={() => toggle(kind)}
							>
								{
									{
										emoji: <FiSmile />,
										gif: <HiOutlineGif size={22} />,
										sticker: <LuSticker />,
									}[kind]
								}
							</button>
						))}
					</div>
					<textarea
						ref={editor}
						aria-label="Message"
						rows={1}
						maxLength={500}
						value={draft}
						placeholder="Write a message…"
						onChange={(e) => {
							setDraft(e.target.value);
							setError("");
						}}
						onPaste={(e) => {
							const file = e.clipboardData.files[0];
							if (file) {
								e.preventDefault();
								readGif(file);
							}
						}}
						onKeyDown={(e) => {
							if (e.nativeEvent.isComposing) return;
							if (e.key === "Enter" && !e.shiftKey) {
								e.preventDefault();
								e.currentTarget.form?.requestSubmit();
							}
							if (e.metaKey || e.ctrlKey) {
								const key = e.key.toLowerCase();
								const mark = (
									{ b: "**", i: "*", u: "__" } as Record<
										string,
										string
									>
								)[key];
								if (mark || key === "k") {
									e.preventDefault();
									if (mark) wrap(mark);
									else toggle("link");
								}
							}
						}}
					/>
					<button
						aria-label="Preview message"
						disabled={!draft.trim() && !attachment}
					>
						<HiArrowRight size={22} />
					</button>
				</div>
				{error && <small role="alert">{error}</small>}
			</form>
		</>
	);
}
