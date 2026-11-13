import React, { useState, useEffect, useRef } from "react";
import {
  MessageCircle,
  X,
  Send,
  RotateCcw,
  Loader2,
  Bot,
  Sparkles,
} from "lucide-react";
import { getChatMessages, streamChat, type ChatMessage } from "@/api/chat";
import MarkdownMessage from "@/components/common/MarkdownMessage";
import PlainTextInput from "@/components/common/PlainTextInput";
import { toast } from "sonner";

interface RetrievalChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentBrickText?: string;
}

export default function RetrievalChatModal({
  isOpen,
  onClose,
  currentBrickText,
}: RetrievalChatModalProps) {
  const [sessionId, setSessionId] = useState<string>(() => {
    const saved = sessionStorage.getItem("retrieval_chat_session_id");
    if (saved) return saved;
    const newId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `session_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem("retrieval_chat_session_id", newId);
    return newId;
  });

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Close on Escape key press
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Load message history when modal opens
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setIsLoadingHistory(true);

    getChatMessages(sessionId)
      .then((history) => {
        if (isMounted && Array.isArray(history)) {
          setMessages(
            history.filter((m) => m.role === "user" || m.role === "assistant"),
          );
        }
      })
      .catch(() => {
        // Normal for a new or empty session
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingHistory(false);
          setTimeout(() => inputRef.current?.focus(), 100);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, sessionId]);

  // Auto-scroll to bottom of messages
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isSending, isOpen]);

  // Clean up ongoing stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const handleNewChat = () => {
    abortControllerRef.current?.abort();
    setIsSending(false);
    const newId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `session_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem("retrieval_chat_session_id", newId);
    setSessionId(newId);
    setMessages([]);
    setInput("");
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleSend = async (textToSend?: string) => {
    const question = (textToSend ?? input).trim();
    if (!question || isSending) return;

    setInput("");
    setIsSending(true);

    // Append user message and prepare empty assistant message placeholder
    setMessages((prev) => [
      ...prev,
      { role: "user", content: question },
      { role: "assistant", content: "" },
    ]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamChat(
        sessionId,
        question,
        (chunk) => {
          setMessages((prev) => {
            if (prev.length === 0) return prev;
            const updated = [...prev];
            const lastIdx = updated.length - 1;
            const lastMsg = updated[lastIdx];
            if (lastMsg && lastMsg.role === "assistant") {
              updated[lastIdx] = {
                ...lastMsg,
                content: lastMsg.content + chunk,
              };
            }
            return updated;
          });
        },
        controller.signal,
      );
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const errorMsg =
        err instanceof Error ? err.message : "Failed to get response";
      toast.error(errorMsg);
      setMessages((prev) => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (
          updated[lastIdx]?.role === "assistant" &&
          !updated[lastIdx].content
        ) {
          updated[lastIdx] = {
            role: "assistant",
            content:
              "Sorry, I couldn't process that question right now. Please try again.",
          };
        }
        return updated;
      });
    } finally {
      setIsSending(false);
      abortControllerRef.current = null;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSend();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
        onClick={onClose}
      />

      {/* Modal Dialog Card */}
      <div
        className="relative w-full max-w-md bg-surface-container-lowest border border-outline-variant/60 rounded-3xl shadow-2xl z-10 flex flex-col h-[82dvh] max-h-145 overflow-hidden animate-in zoom-in-95 duration-200 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-outline-variant/30 flex items-center justify-between shrink-0 bg-surface/50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold font-display text-on-surface flex items-center gap-1.5">
                Study Assistant
                <Sparkles className="w-3.5 h-3.5 text-primary" />
              </h2>
              <p className="text-[11px] text-on-surface-variant truncate">
                Ask questions about language & study
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleNewChat}
              className="p-1.5 text-outline hover:text-primary rounded-xl hover:bg-surface-container transition-all active:scale-90 cursor-pointer"
              title="Start new conversation"
              aria-label="Start new conversation"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-outline hover:text-on-surface rounded-xl hover:bg-surface-container transition-all active:scale-90 cursor-pointer"
              title="Close chat"
              aria-label="Close chat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0 text-left">
          {isLoadingHistory ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 text-primary animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                <MessageCircle className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-on-surface mb-1">
                How can I help you learn?
              </h3>
              <p className="text-xs text-on-surface-variant max-w-xs mb-5 leading-relaxed">
                Ask anything about grammar rules, word nuances, translations, or
                learning tips.
              </p>

              {/* Quick suggestions */}
              <div className="w-full space-y-2">
                {currentBrickText && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSend(
                        `Could you explain the grammar and usage of this sentence: "${currentBrickText}"?`,
                      )
                    }
                    className="w-full text-left p-2.5 rounded-xl border border-outline-variant/50 hover:border-primary/50 bg-surface hover:bg-surface-container text-xs text-on-surface transition-all active:scale-98 cursor-pointer flex items-center gap-2 group"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="truncate">
                      Explain grammar of &ldquo;{currentBrickText}&rdquo;
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    handleSend(
                      "How can I remember new vocabulary more effectively?",
                    )
                  }
                  className="w-full text-left p-2.5 rounded-xl border border-outline-variant/50 hover:border-primary/50 bg-surface hover:bg-surface-container text-xs text-on-surface transition-all active:scale-98 cursor-pointer flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    Tips to remember vocabulary effectively
                  </span>
                </button>
              </div>
            </div>
          ) : (
            messages.map((msg, index) => {
              const isUser = msg.role === "user";
              const isLastAssistant = !isUser && index === messages.length - 1;

              return (
                <div
                  key={index}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`px-3.5 py-2.5 text-xs sm:text-sm rounded-2xl wrap-break-words leading-relaxed ${
                      isUser
                        ? "bg-primary text-on-primary rounded-br-xs max-w-[85%] shadow-xs whitespace-pre-wrap"
                        : "bg-surface-container text-on-surface rounded-bl-xs max-w-[88%] shadow-xs border border-outline-variant/30"
                    }`}
                  >
                    {isUser ? (
                      msg.content
                    ) : (
                      <div>
                        {msg.content && (
                          <MarkdownMessage content={msg.content} />
                        )}
                        {isLastAssistant && isSending && !msg.content && (
                          <span className="inline-flex items-center gap-1 text-outline py-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" />
                          </span>
                        )}
                        {isLastAssistant && isSending && msg.content && (
                          <span className="inline-block w-1.5 h-3.5 ml-1 bg-primary/70 animate-pulse align-middle" />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={handleSubmit}
          autoComplete="off"
          className="p-3 border-t border-outline-variant/30 bg-surface/50 flex items-center gap-2 shrink-0 text-left"
        >
          <div className="flex-1 min-w-0 text-left">
            <PlainTextInput
              inputRef={inputRef}
              id="input-retrieval-chat"
              value={input}
              onChange={setInput}
              placeholder="Ask a question..."
              disabled={isSending}
              autoFocus
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  input.trim() &&
                  !isSending
                ) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              className="w-full bg-surface-container-lowest border border-outline-variant/70 focus:border-primary focus:ring-1 focus:ring-primary/40 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-on-surface text-left outline-none transition-all disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            id="btn-send-chat"
            disabled={!input.trim() || isSending}
            className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0 hover:bg-primary/95 active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
            title="Send message"
            aria-label="Send message"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
