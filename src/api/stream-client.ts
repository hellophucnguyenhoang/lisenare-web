import { API_BASE_URL } from "@/config/env";

export const streamChat = async (
  chatSessionId: string,
  question: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal,
) => {
  const base = API_BASE_URL ?? "";
  const response = await fetch(`${base}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      chat_session_id: chatSessionId,
      learner_question: question,
    }),
    credentials: "include",
    signal,
  });

  if (!response.ok) {
    let errMsg = `Request failed (${response.status})`;
    try {
      const errJson = await response.json();
      errMsg = errJson.detail || errJson.message || errMsg;
    } catch {
      // ignore JSON parse error
    }
    throw new Error(errMsg);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    onChunk(text);
    return;
  }

  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunkValue = decoder.decode(value, { stream: true });
    onChunk(chunkValue);
  }
};
