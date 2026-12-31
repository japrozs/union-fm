"use client";

import { formatChat, type Inline } from "../../shared/chat-format";

const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const tableUrl = projectUrl ? `${projectUrl}/rest/v1/chat_messages` : "";

export type ChatAttachment =
	| { type: "gif"; src: string; label: string; format?: "mp4" }
	| { type: "sticker"; label: string };

export type ChatMessage = {
	id: string;
	createdAt: string;
	name: string;
	color: string;
	action: boolean;
	text: Inline[];
	attachment?: ChatAttachment;
};

type ChatRow = {
	id: string;
	created_at: string;
	username: string;
	color: string;
	message: string;
	is_action: boolean;
	attachment: unknown;
};

export const chatIsConfigured = Boolean(projectUrl && publishableKey);

function headers(extra?: HeadersInit): Headers {
	const result = new Headers(extra);
	if (publishableKey) {
		result.set("apikey", publishableKey);
		result.set("Authorization", `Bearer ${publishableKey}`);
	}
	return result;
}

function toAttachment(value: unknown): ChatAttachment | undefined {
	if (!value || typeof value !== "object") return undefined;
	const item = value as Record<string, unknown>;
	if (item.type === "gif" && typeof item.src === "string" && typeof item.label === "string") {
		const format = item.format === "mp4" || /\.mp4(?:[?#]|$)/i.test(item.src) ? "mp4" : undefined;
		return { type: "gif", src: item.src, label: item.label, ...(format ? { format } : {}) };
	}
	if (item.type === "sticker" && typeof item.label === "string")
		return { type: "sticker", label: item.label };
	return undefined;
}

function fromRow(row: ChatRow): ChatMessage {
	const message = typeof row.message === "string" ? row.message : "";
	return {
		id: row.id,
		createdAt: row.created_at,
		name: row.username,
		color: row.color,
		action: row.is_action,
		text: formatChat(message),
		attachment: toAttachment(row.attachment),
	};
}

export function mergeChatMessages(...groups: ChatMessage[][]): ChatMessage[] {
	const unique = new Map<string, ChatMessage>();
	for (const message of groups.flat()) unique.set(message.id, message);
	return [...unique.values()]
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
		.slice(-100);
}

async function responseError(response: Response): Promise<Error> {
	const body = await response.json().catch(() => null) as { message?: string; details?: string } | null;
	return new Error(body?.message || body?.details || `Chat request failed (${response.status}).`);
}

export async function loadChatMessages(since: string): Promise<ChatMessage[]> {
	if (!chatIsConfigured) throw new Error("Supabase chat is not configured.");
	const query = new URLSearchParams({
		select: "id,created_at,username,color,message,is_action,attachment",
		created_at: `gte.${since}`,
		order: "created_at.desc",
		limit: "100",
	});
	const response = await fetch(`${tableUrl}?${query}`, { headers: headers(), cache: "no-store" });
	if (!response.ok) throw await responseError(response);
	const rows = await response.json() as ChatRow[];
	return rows.map(fromRow).reverse();
}

export async function sendChatMessage(input: {
	name: string;
	color: string;
	message: string;
	action: boolean;
	attachment?: ChatAttachment;
}): Promise<ChatMessage> {
	if (!chatIsConfigured) throw new Error("Supabase chat is not configured.");
	const response = await fetch(tableUrl, {
		method: "POST",
		headers: headers({ "Content-Type": "application/json", Prefer: "return=representation" }),
		body: JSON.stringify({
			username: input.name,
			color: input.color,
			message: input.message,
			is_action: input.action,
			attachment: input.attachment ?? null,
		}),
	});
	if (!response.ok) throw await responseError(response);
	const rows = await response.json() as ChatRow[];
	if (!rows[0]) throw new Error("Supabase saved no chat message.");
	return fromRow(rows[0]);
}

export function subscribeToChat(
	since: string,
	onMessage: (message: ChatMessage) => void,
	onStatus: (status: string) => void,
): () => void {
	if (!projectUrl || !publishableKey) return () => {};
	const socketUrl = new URL(projectUrl);
	socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
	socketUrl.pathname = `${socketUrl.pathname.replace(/\/$/, "")}/realtime/v1/websocket`;
	socketUrl.searchParams.set("apikey", publishableKey);
	socketUrl.searchParams.set("vsn", "1.0.0");

	let closed = false;
	let socket: WebSocket | undefined;
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let ref = 0;
	let joinRef: string | undefined;
	const arrivedAt = Date.parse(since);
	const topic = "realtime:union-fm-chat";
	const nextRef = () => String(++ref);

	function connect() {
		if (closed) return;
		onStatus("Connecting to chat…");
		socket = new WebSocket(socketUrl);
		socket.onopen = () => {
			joinRef = nextRef();
			socket?.send(JSON.stringify({
				topic,
				event: "phx_join",
				payload: {
					config: {
						broadcast: { ack: false, self: false },
						presence: { enabled: false },
						postgres_changes: [{ event: "INSERT", schema: "public", table: "chat_messages" }],
						private: false,
					},
				},
				ref: joinRef,
				join_ref: joinRef,
			}));
			heartbeat = setInterval(() => {
				if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({
					topic: "phoenix", event: "heartbeat", payload: {}, ref: nextRef(),
				}));
			}, 20_000);
		};
		socket.onmessage = (event) => {
			let packet: { topic?: string; event?: string; payload?: Record<string, unknown> };
			try { packet = JSON.parse(String(event.data)); } catch { return; }
			if (packet.event === "phx_reply") {
				const payload = packet.payload as { status?: string } | undefined;
				if (payload?.status === "ok") onStatus("Connected · messages are live");
				else onStatus("Chat setup needs checking in Supabase.");
				return;
			}
			if (packet.event === "postgres_changes") {
				const payload = packet.payload?.data as { record?: ChatRow } | undefined;
				if (payload?.record?.id && Date.parse(payload.record.created_at) >= arrivedAt)
					onMessage(fromRow(payload.record));
			}
		};
		socket.onerror = () => onStatus("Chat connection interrupted; reconnecting…");
		socket.onclose = () => {
			if (heartbeat) clearInterval(heartbeat);
			heartbeat = undefined;
			if (!closed) retry = setTimeout(connect, 2_000);
		};
	}

	connect();
	return () => {
		closed = true;
		if (heartbeat) clearInterval(heartbeat);
		if (retry) clearTimeout(retry);
		if (socket?.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify({ topic, event: "phx_leave", payload: {}, ref: nextRef(), join_ref: joinRef }));
		}
		socket?.close();
	};
}
