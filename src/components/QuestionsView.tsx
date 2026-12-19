import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import type { LearnerStore, QuestionItem, QuestionStage } from '../../shared/types';
import {
  formatDurationUntil,
  getQuestionStage,
  getQuestionStageMeta,
  isQuestionDue,
  QUESTION_STAGES,
  summarizeQuestionStages,
} from '../../shared/spacedRepetition';
import { MarkdownText } from './MarkdownText';

interface ReviewChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface QuestionsViewProps {
  store: LearnerStore;
  onMoveStage: (id: number, stage: QuestionStage) => Promise<void>;
  onChatReview: (
    id: number,
    messages: Array<{ role: 'user' | 'assistant'; text: string }>,
  ) => Promise<{ replyText: string }>;
  onDelete: (id: number) => Promise<void>;
}

export const QuestionsView: React.FC<QuestionsViewProps> = ({
  store,
  onMoveStage,
  onChatReview,
  onDelete,
}) => {
  const [selectedStage, setSelectedStage] = useState<QuestionStage | null>(null);
  const [manualCardId, setManualCardId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [threads, setThreads] = useState<Record<number, ReviewChatEntry[]>>({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [movingStage, setMovingStage] = useState<QuestionStage | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Live tick so 2m / 20m / 2h cards flip to "due" automatically without refreshing
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const stageSummaries = useMemo(
    () => summarizeQuestionStages(store.questions, now),
    [store.questions, now],
  );

  const stageQuestions = useMemo(() => {
    if (!selectedStage) return [];
    return store.questions
      .filter((q) => getQuestionStage(q) === selectedStage)
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
  }, [store.questions, selectedStage]);

  const dueInStage = useMemo(() => {
    if (!selectedStage || selectedStage === 'mastered') return [];
    return stageQuestions.filter((q) => isQuestionDue(q, now));
  }, [stageQuestions, selectedStage, now]);

  const activeCard: QuestionItem | undefined = useMemo(() => {
    if (!selectedStage) return undefined;
    if (manualCardId !== null) {
      const found = stageQuestions.find((q) => q.id === manualCardId);
      if (found) return found;
    }
    if (selectedStage === 'mastered') return undefined;
    return dueInStage[0];
  }, [selectedStage, manualCardId, stageQuestions, dueInStage]);

  const activeStageSummary = selectedStage
    ? stageSummaries.find((s) => s.stage === selectedStage)
    : undefined;

  const activeMessages = activeCard ? threads[activeCard.id] ?? [] : [];
  const visibleMessages = store.settings.hide_user_messages
    ? activeMessages.filter((m) => m.role === 'assistant')
    : activeMessages;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeCard?.id, activeMessages.length, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const handleOpenStage = (stage: QuestionStage) => {
    setSelectedStage(stage);
    setManualCardId(null);
    setDraft('');
    setChatError(null);
    setNowMs(Date.now());
  };

  const handleBack = () => {
    setSelectedStage(null);
    setManualCardId(null);
    setDraft('');
    setChatError(null);
    setNowMs(Date.now());
  };

  const handleSendAnswer = async () => {
    if (!activeCard) return;
    const trimmed = draft.trim();
    if (!trimmed || sending) return;

    const existing = threads[activeCard.id] ?? [];
    const userMsg: ReviewChatEntry = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextMessages = [...existing, userMsg];

    setDraft('');
    setChatError(null);
    setThreads((prev) => ({ ...prev, [activeCard.id]: nextMessages }));
    setSending(true);

    try {
      const res = await onChatReview(
        activeCard.id,
        nextMessages.map((m) => ({ role: m.role, text: m.text })),
      );
      const replyText = res.replyText.trim();
      if (replyText) {
        setThreads((prev) => ({
          ...prev,
          [activeCard.id]: [
            ...(prev[activeCard.id] ?? nextMessages),
            { id: `a_${Date.now()}`, role: 'assistant', text: replyText },
          ],
        }));
      }
    } catch (err: unknown) {
      setChatError(err instanceof Error ? err.message : 'Failed to evaluate answer.');
    } finally {
      setSending(false);
    }
  };

  const handleSelectStage = async (targetStage: QuestionStage) => {
    if (!activeCard || movingStage) return;
    const movedCardId = activeCard.id;
    setMovingStage(targetStage);
    setChatError(null);
    try {
      await onMoveStage(movedCardId, targetStage);
      setThreads((prev) => {
        const next = { ...prev };
        delete next[movedCardId];
        return next;
      });
      setManualCardId(null);
      setDraft('');
      setNowMs(Date.now());
    } finally {
      setMovingStage(null);
    }
  };

  const handleDeleteCard = async (id: number) => {
    await onDelete(id);
    setThreads((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (manualCardId === id) {
      setManualCardId(null);
    }
  };

  // === STAGE BOXES OVERVIEW ===
  if (!selectedStage) {
    return (
      <div className="h-full overflow-y-auto px-5 md:px-10 pt-16 pb-10 lg:py-10">
        <div className="max-w-4xl mx-auto space-y-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Question List
          </h1>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {stageSummaries.map((s) => {
              const isMastered = s.stage === 'mastered';
              const hasDue = !isMastered && s.due > 0;
              const nextWait =
                !isMastered && s.due === 0 && s.nextDueAt
                  ? formatDurationUntil(s.nextDueAt, now)
                  : null;

              const boxStyle = isMastered
                ? s.total > 0
                  ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 hover:border-emerald-400 dark:hover:border-emerald-700'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
                : hasDue
                  ? 'border-blue-400 dark:border-blue-500/80 bg-blue-50/70 dark:bg-blue-950/25 hover:border-blue-500 dark:hover:border-blue-400'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700';

              return (
                <button
                  key={s.stage}
                  type="button"
                  onClick={() => handleOpenStage(s.stage)}
                  aria-label={`${s.label} stage: ${s.total} total${isMastered ? '' : `, ${s.due} due`}`}
                  className={`group flex flex-col justify-between text-left rounded-xl border p-5 min-h-[124px] transition-colors ${boxStyle}`}
                >
                  <span
                    className={`text-sm font-medium ${
                      isMastered && s.total > 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : hasDue
                          ? 'text-blue-700 dark:text-blue-300'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {s.label}
                  </span>

                  <div className="flex items-baseline justify-between gap-2 pt-4">
                    <span className="text-3xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                      {s.total}
                    </span>

                    {isMastered ? (
                      <span className="text-xs font-medium text-emerald-600/80 dark:text-emerald-400/80 tabular-nums">
                        {s.total === 1 ? 'card' : 'cards'}
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          hasDue
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {hasDue ? `${s.due} due` : nextWait ? nextWait : '0 due'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // === STAGE CHAT REVIEW VIEW ===
  const stageMeta = getQuestionStageMeta(selectedStage);
  const currentCardStage = activeCard ? getQuestionStage(activeCard) : selectedStage;

  return (
    <div className="relative flex flex-col h-full min-h-0">
      {/* Floating Back button — sits directly below mobile hamburger menu with matching size & style */}
      <button
        type="button"
        onClick={handleBack}
        aria-label="Back to stages"
        className="fixed lg:absolute top-[52px] lg:top-2.5 left-3 z-30 p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>

      {/* Floating Trash button (top-right, no header bar) */}
      {activeCard && (
        <button
          type="button"
          onClick={() => void handleDeleteCard(activeCard.id)}
          aria-label={`Delete question ${activeCard.id}`}
          title="Delete question"
          className="absolute top-2.5 right-3 z-30 h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      )}

      {/* Chat / Waiting Area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 md:px-8 pt-24 pb-6 lg:py-6">
        <div
          className={`max-w-3xl mx-auto ${
            activeCard ? 'space-y-6' : 'h-full flex flex-col justify-center'
          }`}
        >
          {activeCard ? (
            <>
              {/* Active Question Prompt (opens the conversation) */}
              <article className="flex flex-col items-start">
                <div className="w-full pb-4 border-b border-slate-400 dark:border-slate-500">
                  <MarkdownText content={activeCard.prompt} className="prose-scale font-medium" />
                </div>
              </article>

              {/* Conversation messages (respects hide_user_messages just like main ChatView) */}
              {visibleMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <article
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {isUser ? (
                      <div
                        dir="auto"
                        className="max-w-[85%] px-4 py-3 rounded-xl bg-slate-900 text-white dark:bg-blue-600 text-sm leading-relaxed whitespace-pre-wrap"
                      >
                        {msg.text}
                      </div>
                    ) : (
                      <div className="w-full pb-4 border-b border-slate-400 dark:border-slate-500">
                        <MarkdownText content={msg.text} className="prose-scale" />
                      </div>
                    )}
                  </article>
                );
              })}

              {sending && (
                <div className="py-2" role="status" aria-live="polite">
                  <span className="quiet-breath">Working</span>
                </div>
              )}

              {chatError && (
                <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                  {chatError}
                </p>
              )}
            </>
          ) : (
            <div className="space-y-6 w-full max-w-2xl mx-auto">
              <div className="text-center space-y-1.5">
                <p className="text-base font-medium text-slate-700 dark:text-slate-200">
                  {selectedStage === 'mastered'
                    ? stageQuestions.length === 0
                      ? 'No mastered questions yet'
                      : `${stageQuestions.length} mastered`
                    : stageQuestions.length === 0
                      ? 'Empty'
                      : 'Nothing due right now'}
                </p>
                {selectedStage !== 'mastered' && activeStageSummary?.nextDueAt && (
                  <p className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    Next in {formatDurationUntil(activeStageSummary.nextDueAt, now)}
                  </p>
                )}
              </div>

              {stageQuestions.length > 0 && (
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border-t border-b border-slate-200/80 dark:border-slate-800/80">
                  {stageQuestions.map((q) => {
                    const due = isQuestionDue(q, now);
                    const wait = selectedStage === 'mastered' ? null : due ? 'due' : formatDurationUntil(q.due_at, now);
                    return (
                      <div key={q.id} className="flex items-center justify-between gap-3 py-3">
                        <button
                          type="button"
                          onClick={() => setManualCardId(q.id)}
                          className="flex-1 min-w-0 text-left group"
                        >
                          <p
                            dir="auto"
                            className="text-sm text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate transition-colors"
                          >
                            {q.prompt}
                          </p>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {wait && (
                            <span
                              className={`text-xs tabular-nums ${
                                due
                                  ? 'text-blue-600 dark:text-blue-400 font-medium'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {wait}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteCard(q.id)}
                            aria-label={`Delete question ${q.id}`}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Stage Strip + Minimal Empty Chat Box (no extra buttons) */}
      {activeCard && (
        <div className="px-5 md:px-8 pb-5 pt-2 shrink-0">
          <div className="max-w-3xl mx-auto space-y-2.5">
            {/* Clickable Stage Selector directly above the textbox */}
            <div
              role="group"
              aria-label="Move question to stage"
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              {QUESTION_STAGES.map((s) => {
                const isCurrent = currentCardStage === s.id;
                const isMastered = s.id === 'mastered';
                const busy = movingStage === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={Boolean(movingStage)}
                    onClick={() => void handleSelectStage(s.id)}
                    aria-pressed={isCurrent}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      isMastered
                        ? isCurrent
                          ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950'
                          : 'border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                        : isCurrent
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-blue-500 dark:bg-blue-600 dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111827] hover:border-blue-400 hover:text-blue-700 dark:hover:border-blue-500 dark:hover:text-blue-300'
                    }`}
                  >
                    {busy ? '...' : s.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Clean empty textbox — inspired directly by main ChatView, no extra buttons */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendAnswer();
              }}
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] focus-within:ring-2 focus-within:ring-blue-500/30 transition-shadow">
                <textarea
                  ref={textareaRef}
                  aria-label="Answer input"
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendAnswer();
                    }
                  }}
                  placeholder="Type your answer..."
                  className="block w-full resize-none px-4 py-2.5 text-sm leading-5 max-h-[180px] overflow-y-auto bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none rtl-auto"
                />
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
