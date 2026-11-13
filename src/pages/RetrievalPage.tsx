import { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getNextBrick } from "@/api/bricks";
import {
  playShortAudio,
  playBrickAudio,
  getAudioMediaStream,
  createMediaRecorder,
  getSupportedAudioMimeType,
} from "@/utils/audio";
import {
  transcribeAudio,
  compareSentences,
  createBrickReview,
  type Rating,
} from "@/api/evaluation";
import RetrievalHeader from "@/components/retrieval/RetrievalHeader";
import RetrievalFlashcard from "@/components/retrieval/RetrievalFlashcard";
import RetrievalInputSection from "@/components/retrieval/RetrievalInputSection";
import RetrievalEvaluationModal from "@/components/retrieval/RetrievalEvaluationModal";
import RetrievalInstructionsPage from "@/components/retrieval/RetrievalInstructionsPage";
import RetrievalChatModal from "@/components/retrieval/RetrievalChatModal";
import ReportBrickModal from "@/components/bricks/ReportBrickModal";
import { Plus, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { type Brick, type AuthMode } from "@/types";
import { useLearnerMe } from "@/hooks/useLearner";
import { useSkipBrick, useBrickImage } from "@/hooks/useBricks";
import { useHeader } from "@/context/HeaderContext";

interface RetrievalPageProps {
  onTypingModeChange?: (isTyping: boolean) => void;
  onNavigateToAddBrick?: () => void;
  onNavigateToEditBrick?: (brick: Brick) => void;
  targetBrickId?: number | null;
  onClearTargetBrickId?: () => void;
  finishedCount?: number;
  onIncrementFinishedCount?: () => void;
  elapsedSeconds?: number;
  onTickTimer?: () => void;
  onOpenAuth?: (mode: AuthMode) => void;
}

export default function RetrievalPage({
  onTypingModeChange,
  onNavigateToAddBrick,
  onNavigateToEditBrick,
  targetBrickId,
  onClearTargetBrickId,
  finishedCount: propFinishedCount,
  onIncrementFinishedCount,
  elapsedSeconds: propElapsedSeconds,
  onTickTimer,
  onOpenAuth,
}: RetrievalPageProps) {
  const [localFinishedCount, setLocalFinishedCount] = useState(0);
  const [localElapsedSeconds, setLocalElapsedSeconds] = useState(0);
  const [showInstructions, setShowInstructions] = useState(false);

  const finishedCount = propFinishedCount ?? localFinishedCount;
  const elapsedSeconds = propElapsedSeconds ?? localElapsedSeconds;

  // Session timer ticks every second
  useEffect(() => {
    const timer = setInterval(() => {
      if (onTickTimer) {
        onTickTimer();
      } else {
        setLocalElapsedSeconds((prev) => prev + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [onTickTimer]);

  const [currentBrickId, setCurrentBrickId] = useState<number | null>(
    targetBrickId ?? null,
  );
  const [lastBrickId, setLastBrickId] = useState<number | null>(null);

  const qc = useQueryClient();

  const [prevTargetId, setPrevTargetId] = useState(targetBrickId);
  if (targetBrickId !== prevTargetId) {
    setPrevTargetId(targetBrickId);
    setCurrentBrickId(targetBrickId ?? null);
  }

  // Turn state
  const [isRevealed, setIsRevealed] = useState(false);
  const [hasRevealedAnswer, setHasRevealedAnswer] = useState(false);
  const [hasListenedTargetAudio, setHasListenedTargetAudio] = useState(false);
  const [hasSubmittedThisTurn, setHasSubmittedThisTurn] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const firstScoreRef = useRef<number | null>(null);
  const [typedAnswer, setTypedAnswer] = useState("");
  const [showTypeInput, setShowTypeInput] = useState<boolean>(() => {
    try {
      return localStorage.getItem("preferred_retrieval_mode") === "keyboard";
    } catch {
      return false;
    }
  });

  const handleToggleTypeInput = (isKeyboard: boolean) => {
    setShowTypeInput(isKeyboard);
    try {
      localStorage.setItem(
        "preferred_retrieval_mode",
        isKeyboard ? "keyboard" : "mic",
      );
    } catch {
      // Ignore localStorage errors
    }
  };
  const [learnerAudioUrl, setLearnerAudioUrl] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const skipBrickMutation = useSkipBrick();

  const [evaluationResult, setEvaluationResult] = useState<{
    score: number;
    targetText: string;
    learnerText: string;
    context?: string | null;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const { data: learner } = useLearnerMe();
  const isLoggedIn = Boolean(learner);

  // Fetch the active brick via React Query (uses currentBrickId when learner selected a specific brick)
  const {
    data: activeBrick,
    isLoading: isLoadingBrick,
    refetch,
  } = useQuery({
    queryKey: ["bricks", "retrieval-next", currentBrickId],
    queryFn: () => getNextBrick({ brickId: currentBrickId }),
    enabled: isLoggedIn,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });

  const { data: activeBrickImageUrl } = useBrickImage(
    activeBrick?.id,
    activeBrick?.imagePath,
  );

  const isAnswerRevealed =
    hasRevealedAnswer || isRevealed || hasListenedTargetAudio;

  const handleToggleReveal = () => {
    setIsRevealed((prev) => {
      const next = !prev;
      if (next) {
        setHasRevealedAnswer(true);
      }
      return next;
    });
  };

  // Reset turn state whenever active brick changes
  if (activeBrick && activeBrick.id !== lastBrickId) {
    setLastBrickId(activeBrick.id);
    setIsRevealed(false);
    setHasRevealedAnswer(false);
    setHasListenedTargetAudio(false);
    setHasSubmittedThisTurn(false);
    firstScoreRef.current = null;
    setTypedAnswer("");
    setEvaluationResult(null);
    setLearnerAudioUrl(null);
    setIsLoadingAudio(false);
  }

  const { setHeaderContent } = useHeader();

  // Dynamically update the fixed sticky header with real-time retrieval stats
  useEffect(() => {
    if (!isLoggedIn || !activeBrick) {
      setHeaderContent(null);
      return;
    }
    setHeaderContent(
      <RetrievalHeader
        finishedCount={finishedCount}
        elapsedSeconds={elapsedSeconds}
        isAnswerRevealed={isAnswerRevealed}
        hasSubmittedThisTurn={hasSubmittedThisTurn}
      />,
    );
    return () => setHeaderContent(null);
  }, [
    isLoggedIn,
    activeBrick,
    finishedCount,
    elapsedSeconds,
    isAnswerRevealed,
    hasSubmittedThisTurn,
    setHeaderContent,
  ]);

  // Notify parent of typing mode change if needed
  useEffect(() => {
    onTypingModeChange?.(showTypeInput);
    return () => {
      onTypingModeChange?.(false);
    };
  }, [showTypeInput, onTypingModeChange]);

  const handleStartRecording = async () => {
    setLearnerAudioUrl(null);
    audioChunksRef.current = [];

    try {
      const stream = await getAudioMediaStream();
      streamRef.current = stream;
      const recorder = createMediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.start();
      setIsRecording(true);
    } catch (err: unknown) {
      console.warn("Microphone access error:", err);
      const error = err as { name?: string; message?: string };
      const msg =
        error?.name === "NotAllowedError" ||
        error?.name === "PermissionDeniedError"
          ? "Microphone permission was denied. Please allow microphone access in your browser settings."
          : error?.message || "Could not access microphone.";
      toast.error(msg);
    }
  };

  const handleCancelRecording = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    audioChunksRef.current = [];
    setIsRecording(false);
  };

  const handleSubmitRecording = async () => {
    if (!activeBrick) return;

    if (
      !mediaRecorderRef.current ||
      mediaRecorderRef.current.state === "inactive"
    ) {
      setIsRecording(false);
      return;
    }

    const recorder = mediaRecorderRef.current;

    // Collect audio blob on stop
    const audioBlobPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const mimeType =
          recorder.mimeType || getSupportedAudioMimeType() || "audio/webm";
        const blob = new Blob(audioChunksRef.current, {
          type: mimeType,
        });
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        resolve(blob);
      };
    });

    recorder.stop();
    setIsRecording(false);
    setIsEvaluating(true);

    try {
      const blob = await audioBlobPromise;
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        setLearnerAudioUrl(url);

        // 1. Transcribe audio via /audio/transcripts
        const transcript = await transcribeAudio(blob);

        // 2. Compare transcript with target text via /text/sentence-comparison
        const res = await compareSentences({
          sentence1: transcript || "",
          sentence2: activeBrick.targetText,
        });

        if (firstScoreRef.current === null) {
          firstScoreRef.current = res.score;
        }

        setHasSubmittedThisTurn(true);
        setIsRevealed(true);
        setHasRevealedAnswer(true);
        setEvaluationResult({
          score: res.score,
          targetText: activeBrick.targetText,
          learnerText: transcript || "",
          context: activeBrick.context,
        });
      } else {
        toast.error("No audio recorded. Please try again.");
      }
    } catch (err) {
      console.error("Evaluation error:", err);
      toast.error("Evaluation failed. Please try again.");
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleTypedSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    if (!activeBrick || typedAnswer.trim() === "") return;

    setIsEvaluating(true);
    try {
      const res = await compareSentences({
        sentence1: typedAnswer.trim(),
        sentence2: activeBrick.targetText,
      });

      if (firstScoreRef.current === null) {
        firstScoreRef.current = res.score;
      }

      setHasSubmittedThisTurn(true);
      setIsRevealed(true);
      setHasRevealedAnswer(true);
      setEvaluationResult({
        score: res.score,
        targetText: activeBrick.targetText,
        learnerText: typedAnswer.trim(),
        context: activeBrick.context,
      });
    } catch (err) {
      console.error("Typed evaluation error:", err);
      toast.error("Evaluation failed. Please try again.");
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleNext = async () => {
    setEvaluationResult(null);
    firstScoreRef.current = null;
    if (onIncrementFinishedCount) {
      onIncrementFinishedCount();
    } else {
      setLocalFinishedCount((prev) => prev + 1);
    }
    setIsRevealed(false);
    setHasRevealedAnswer(false);
    setHasListenedTargetAudio(false);
    setHasSubmittedThisTurn(false);
    setTypedAnswer("");
    setLearnerAudioUrl(null);

    if (currentBrickId != null) {
      setCurrentBrickId(null);
      onClearTargetBrickId?.();
      qc.invalidateQueries({ queryKey: ["bricks", "retrieval-next"] });
    } else {
      const result = await refetch();
      if (!result.data) {
        toast.success("Session completed! Great job!");
      }
    }
  };

  const handleSubmitReview = async (rating: Rating) => {
    if (!activeBrick || isSubmittingReview) return;
    setIsSubmittingReview(true);
    try {
      await createBrickReview({
        brick_id: activeBrick.id,
        rating,
        is_answer_revealed: isAnswerRevealed,
        learner_target_text: evaluationResult?.learnerText || null,
        first_score: firstScoreRef.current ?? evaluationResult?.score ?? 0,
      });
      qc.invalidateQueries({ queryKey: ["brick-memories"] });
      qc.invalidateQueries({ queryKey: ["stats"] });
      // Invalidate brick list caches (infinite list, exists checks) but NOT
      // "retrieval-next" — that is explicitly controlled by handleNext()
      // via refetch() or invalidateQueries. Invalidating the root ["bricks"]
      // key would cause a redundant double-fetch of the next brick.
      qc.invalidateQueries({ queryKey: ["bricks", "infinite"] });
      qc.invalidateQueries({ queryKey: ["bricks", "exists"] });
      await handleNext();
    } catch (err) {
      console.error("Failed to submit review:", err);
      toast.error("Failed to save review. Please try again.");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  if (!isLoggedIn) {
    return (
      <div className="grow flex flex-col items-center justify-center px-4 sm:px-6 py-8 max-w-md mx-auto w-full min-h-[calc(100dvh-5rem)] text-center animate-in fade-in duration-300">
        <div className="w-16 h-16 rounded-2xl bg-white border border-primary/20 shadow-xs flex items-center justify-center mb-5 overflow-hidden p-2">
          <img
            src="/favicon.svg"
            alt="Lisenare logo"
            className="w-full h-full object-contain rounded-xl"
          />
        </div>
        <h2 className="text-xl sm:text-2xl font-bold font-display text-on-surface mb-2">
          Start practicing bricks
        </h2>
        <p className="text-xs text-on-surface-variant max-w-xs mb-6 leading-relaxed">
          Sign in to your account to review vocabulary, practice pronunciation
          with speech evaluation, and build your memory stability.
        </p>
        {onOpenAuth && (
          <button
            type="button"
            onClick={() => onOpenAuth("login")}
            className="py-3 px-6 bg-primary hover:bg-primary/95 text-on-primary font-bold text-xs rounded-xl shadow-xs transition-all active:scale-98 cursor-pointer"
          >
            Log in to practice
          </button>
        )}
      </div>
    );
  }

  if (isLoadingBrick) {
    return (
      <div className="grow flex flex-col items-center justify-center px-4 sm:px-6 py-8 max-w-lg mx-auto w-full min-h-[calc(100dvh-5rem)] text-center animate-in fade-in duration-300">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
      </div>
    );
  }

  if (showInstructions) {
    return (
      <RetrievalInstructionsPage
        onBack={() => setShowInstructions(false)}
        onNavigateToAddBrick={onNavigateToAddBrick}
      />
    );
  }

  if (!activeBrick) {
    return (
      <div className="grow flex flex-col items-center justify-center px-4 sm:px-6 py-8 max-w-lg mx-auto w-full min-h-[calc(100dvh-5rem)] text-center animate-in fade-in duration-300">
        {/* Title */}
        <h2 className="text-2xl sm:text-3xl font-bold font-display text-on-surface tracking-tight mb-2">
          Next brick?
        </h2>

        {/* Subtitle */}
        <p className="text-sm text-on-surface-variant max-w-xs mx-auto mb-8 leading-relaxed">
          Add a new brick and start practicing.
        </p>

        {/* Add brick button */}
        {onNavigateToAddBrick && (
          <button
            type="button"
            id="btn-empty-add-brick"
            onClick={onNavigateToAddBrick}
            className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-primary text-on-primary font-bold text-sm shadow-md shadow-primary/20 hover:bg-primary/95 active:scale-95 transition-all cursor-pointer"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>Add brick</span>
          </button>
        )}

        {/* Subtle Chat Assistant button */}
        <button
          type="button"
          id="btn-retrieval-chat-empty"
          onClick={() => setIsChatOpen(true)}
          className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-30 p-2.5 sm:px-3 sm:py-2 bg-surface-container-lowest/90 hover:bg-surface-container border border-outline-variant/60 hover:border-primary/50 rounded-full shadow-md hover:shadow-lg text-outline hover:text-primary transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer backdrop-blur-xs select-none"
          title="Ask AI a question"
          aria-label="Ask AI a question"
        >
          <MessageCircle className="w-4 h-4 text-primary" />
          <span className="text-xs font-semibold text-on-surface">Ask AI</span>
        </button>

        <RetrievalChatModal
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
        />
      </div>
    );
  }

  const handlePlayAudio = async (startTimeSec?: number) => {
    if (isLoadingAudio || !activeBrick) return;
    setIsLoadingAudio(true);
    try {
      setHasListenedTargetAudio(true);
      await playBrickAudio(activeBrick.id, startTimeSec);
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleSkipBrick = async (forcedSkipped?: boolean) => {
    if (!activeBrick || skipBrickMutation.isPending) return;
    const targetBrick = activeBrick;
    const nextSkippedState =
      typeof forcedSkipped === "boolean"
        ? forcedSkipped
        : !targetBrick.isSkipped;

    try {
      await skipBrickMutation.mutateAsync({
        brickId: targetBrick.id,
        isSkipped: nextSkippedState,
      });

      if (nextSkippedState) {
        toast.success("Brick skipped", {
          action: {
            label: "Undo",
            onClick: () => handleSkipBrick(false),
          },
        });
        await handleNext();
      } else {
        toast.success("Brick unskipped");
        qc.invalidateQueries({ queryKey: ["bricks", "retrieval-next"] });
      }
    } catch (err) {
      console.error("Failed to update brick skip status:", err);
      toast.error("Failed to update brick. Please try again.");
    }
  };

  return (
    <div
      className="grow flex flex-col items-center justify-center px-4 sm:px-6 py-4 sm:py-8 max-w-lg mx-auto w-full min-h-[calc(100dvh-5rem)] animate-in fade-in duration-300"
    >
      {/* Main flashcard & Interactive input section */}
      <div className="w-full max-w-full space-y-4 min-w-0">
        <RetrievalFlashcard
          activeBrick={activeBrick}
          isRevealed={isRevealed}
          isLoadingAudio={isLoadingAudio}
          onToggleReveal={handleToggleReveal}
          onPlayAudio={handlePlayAudio}
          onEditBrick={
            onNavigateToEditBrick
              ? () => onNavigateToEditBrick(activeBrick)
              : undefined
          }
          onSkipBrick={handleSkipBrick}
          onReportBrick={() => setIsReportModalOpen(true)}
        />

        <RetrievalInputSection
          activeBrickId={activeBrick?.id}
          finishedCount={finishedCount}
          showTypeInput={showTypeInput}
          onToggleTypeInput={() => handleToggleTypeInput(!showTypeInput)}
          typedAnswer={typedAnswer}
          onChangeTypedAnswer={setTypedAnswer}
          onSubmitTypedAnswer={handleTypedSubmit}
          onCancelTypeInput={() => handleToggleTypeInput(false)}
          isRecording={isRecording}
          isEvaluating={isEvaluating}
          onStartRecording={handleStartRecording}
          onSubmitRecording={handleSubmitRecording}
          onCancelRecording={handleCancelRecording}
          showNextButton={false}
          onNext={handleNext}
          onOpenInstructions={() => setShowInstructions(true)}
        />
      </div>

      {/* Evaluation dialog */}
      {evaluationResult && (
        <RetrievalEvaluationModal
          score={evaluationResult.score}
          targetText={evaluationResult.targetText}
          learnerText={evaluationResult.learnerText}
          context={evaluationResult.context ?? activeBrick?.context}
          imageUrl={activeBrickImageUrl}
          onClose={() => setEvaluationResult(null)}
          onSubmitReview={handleSubmitReview}
          isSubmitting={isSubmittingReview}
          isLoadingTargetAudio={isLoadingAudio}
          onPlayTargetAudio={() => handlePlayAudio()}
          onPlayLearnerAudio={() => playShortAudio(learnerAudioUrl)}
          hasLearnerAudio={Boolean(learnerAudioUrl)}
        />
      )}

      {/* Report brick dialog */}
      {activeBrick && (
        <ReportBrickModal
          isOpen={isReportModalOpen}
          brickId={activeBrick.id}
          targetText={activeBrick.targetText}
          onClose={() => setIsReportModalOpen(false)}
        />
      )}

      {/* Subtle Chat Assistant button */}
      <button
        type="button"
        id="btn-retrieval-chat"
        onClick={() => setIsChatOpen(true)}
        className="fixed bottom-5 right-5 sm:bottom-6 sm:right-6 z-30 p-2.5 sm:px-3 sm:py-2 bg-surface-container-lowest/90 hover:bg-surface-container border border-outline-variant/60 hover:border-primary/50 rounded-full shadow-md hover:shadow-lg text-outline hover:text-primary transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer backdrop-blur-xs select-none"
        title="Ask AI a question"
        aria-label="Ask AI a question"
      >
        <MessageCircle className="w-4 h-4 text-primary" />
        <span className="text-xs font-semibold text-on-surface">Ask AI</span>
      </button>

      {/* Chat assistant modal */}
      <RetrievalChatModal
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        currentBrickText={activeBrick?.targetText}
      />
    </div>
  );
}
