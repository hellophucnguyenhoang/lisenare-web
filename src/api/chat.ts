import { request } from "@/api/client";
import { streamChat } from "@/api/stream-client";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ChatMessage {
  role?: ChatRole;
  content: string;
}

export interface ChatLearnerRequest {
  chat_session_id: string;
  learner_question: string;
}

/**
 * Fetch chat message history for a given session ID.
 */
export async function getChatMessages(sessionId: string): Promise<ChatMessage[]> {
  return request<ChatMessage[]>(`/chat/${encodeURIComponent(sessionId)}`);
}

export { streamChat };
