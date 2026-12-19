import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  X,
} from 'lucide-react';
import type { ChatImageAttachment, LearnerStore, Textbook } from '../../shared/types';
import { extractTextbookSections } from '../../shared/tagging';
import { stripStreamingQuestionBlock } from '../../shared/learnerLogic';
import { MarkdownText } from './MarkdownText';
import { MessageTraceBox } from './MessageTraceBox';

interface ChatViewProps {
  store: LearnerStore;
  sending: boolean;
  extractingQuestions: boolean;
  onSendMessage: (text: string, images?: ChatImageAttachment[]) => Promise<void>;
  onExtractQuestionsFromTextbook: (tbId: string) => Promise<void>;
  onAcceptProposedQuestion: (messageId: string, proposalId: string) => Promise<void>;
  onOpenTextbooks: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  store,
  sending,
  extractingQuestions,
  onSendMessage,
  onExtractQuestionsFromTextbook,
  onAcceptProposedQuestion,
  onOpenTextbooks,
}) => {
  const [draft, setDraft] = useState('');
  const [pastedImages, setPastedImages] = useState<ChatImageAttachment[]>([]);
  const [showReader, setShowReader] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [approvingIds, setApprovingIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeTextbookIds = Array.isArray(store.active_textbook_ids)
    ? store.active_textbook_ids
    : store.active_textbook_id
      ? [store.active_textbook_id]
      : [];
  const activeTextbooks: Textbook[] = store.textbooks.filter(
    (t) => !t.archived && activeTextbookIds.includes(t.id),
  );

  const visibleMessages = store.settings.hide_user_messages
    ? store.active_chat.filter((m) => m.role === 'assistant')
    : store.active_chat;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [store.active_chat.length, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft]);

  const submit = async () => {
    const trimmed = draft.trim();
    if ((!trimmed && pastedImages.length === 0) || sending) return;
    const imagesToSend = pastedImages.length > 0 ? pastedImages : undefined;
    setDraft('');
    setPastedImages([]);
    await onSendMessage(trimmed, imagesToSend);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageItems = items.filter((item) => item.type.startsWith('image/'));
    if (imageItems.length === 0) return;
    e.preventDefault();
    for (const item of imageItems) {
      const file = item.getAsFile();
      if (!file) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        if (commaIdx < 0) return;
        const base64 = result.slice(commaIdx + 1);
        setPastedImages((prev) =>
          prev.length >= 4 ? prev : [...prev, { mime_type: file.type || 'image/png', data: base64 }],
        );
      };
      reader.readAsDataURL(file);
    }
  };

  const toggleTrace = (id: string) => {
    setExpandedTraces((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleApproveProposal = async (messageId: string, proposalId: string) => {
    if (approvingIds[proposalId]) return;
    setApprovingIds((prev) => ({ ...prev, [proposalId]: true }));
    try {
      await onAcceptProposedQuestion(messageId, proposalId);
    } finally {
      setApprovingIds((prev) => ({ ...prev, [proposalId]: false }));
    }
  };

  return (
    <div className="flex h-full min-h-0">
      {/* Main Chat Column */}
      <div className="relative flex flex-col flex-1 min-w-0 h-full">
        {activeTextbooks.length > 0 && (
          <button
            type="button"
            onClick={() => setShowReader((v) => !v)}
            aria-label={showReader ? 'Hide textbook pane' : 'Show textbook pane'}
            className="hidden xl:flex items-center gap-1.5 absolute top-3 right-4 z-10 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-[#0f141f]/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {showReader ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
            <span>{showReader ? 'Hide Source' : activeTextbooks.length > 1 ? `Source (${activeTextbooks.length})` : 'Source'}</span>
          </button>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 md:px-8 pt-14 pb-6 lg:py-6">
          <div className={`max-w-3xl mx-auto ${visibleMessages.length === 0 && !sending ? 'h-full flex items-center justify-center' : 'space-y-6'}`}>
            {visibleMessages.length === 0 && !sending ? (
              <p className="text-lg md:text-xl font-medium tracking-tight text-slate-400 dark:text-slate-500 text-center">
                What would you like to work on?
              </p>
            ) : (
              visibleMessages.map((msg) => {
                const isUser = msg.role === 'user';
                const traceOpen = Boolean(expandedTraces[msg.id]);
                const meta = msg.metadata;

                return (
                  <article
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {isUser ? (
                      <div className="max-w-[85%] space-y-2 px-4 py-3 rounded-xl bg-slate-900 text-white dark:bg-blue-600 text-sm leading-relaxed rtl-auto whitespace-pre-wrap">
                        {msg.images && msg.images.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {msg.images.map((img, i) => (
                              <img
                                key={i}
                                src={`data:${img.mime_type};base64,${img.data}`}
                                alt={`Attachment ${i + 1}`}
                                className="max-h-40 rounded-lg object-cover border border-white/20"
                              />
                            ))}
                          </div>
                        )}
                        {msg.text && <span>{msg.text}</span>}
                      </div>
                    ) : (
                      <div className="w-full space-y-2.5 pb-4 border-b border-slate-400 dark:border-slate-500">
                        {!store.settings.hide_thoughts && meta && (
                          <MessageTraceBox
                            meta={meta}
                            open={traceOpen}
                            onToggle={() => toggleTrace(msg.id)}
                          />
                        )}

                        {(() => {
                          const strippedText = stripStreamingQuestionBlock(msg.text);
                          const proposedQuestions = msg.proposed_questions ?? [];
                          return (
                            <>
                              {strippedText && (
                                <MarkdownText
                                  content={strippedText}
                                  className="prose-scale"
                                />
                              )}

                              {proposedQuestions.length > 0 && (
                                <div
                                  aria-label="Extracted questions awaiting approval"
                                  className={`${strippedText ? 'mt-2' : ''} space-y-2`}
                                >
                                  {proposedQuestions.map((q) => {
                              const saved = typeof q.added_question_id === 'number';
                              const busy = Boolean(approvingIds[q.id]);
                              return (
                                <div
                                  key={q.id}
                                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white/80 dark:bg-[#0f141f] px-3.5 py-2.5"
                                >
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <p
                                      dir="auto"
                                      className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug"
                                    >
                                      {q.prompt}
                                    </p>
                                    <p
                                      dir="auto"
                                      className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed"
                                    >
                                      {q.answer}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={saved || busy}
                                    aria-label={
                                      saved
                                        ? `Added to Question List as Q#${q.added_question_id}`
                                        : `Approve and add question: ${q.prompt}`
                                    }
                                    aria-pressed={saved}
                                    title={saved ? `Added (Q#${q.added_question_id})` : 'Add to Question List'}
                                    onClick={() => void handleApproveProposal(msg.id, q.id)}
                                    className={`shrink-0 mt-0.5 inline-flex items-center justify-center h-8 w-8 rounded-lg border transition-colors ${
                                      saved
                                        ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950 cursor-default'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400 disabled:opacity-60'
                                    }`}
                                  >
                                    {busy ? (
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                      <Check className={`w-4 h-4 ${saved ? 'stroke-[2.5]' : ''}`} />
                                    )}
                                  </button>
                                </div>
                              );
                                  })}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </article>
                );
              })
            )}

            {sending && (
              <div className="py-2" role="status" aria-live="polite">
                <span className="quiet-breath">Working</span>
              </div>
            )}
          </div>
        </div>

        {/* Minimal single-box Composer (Enter to send, paste images directly) */}
        <div className="px-5 md:px-8 pb-5 pt-2 shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="max-w-3xl mx-auto"
          >
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] focus-within:ring-2 focus-within:ring-blue-500/30 transition-shadow">
              {pastedImages.length > 0 && (
                <div className="flex flex-wrap gap-2 px-3 pt-3">
                  {pastedImages.map((img, idx) => (
                    <div key={idx} className="relative group">
                      <img
                        src={`data:${img.mime_type};base64,${img.data}`}
                        alt={`Pasted image ${idx + 1}`}
                        className="h-14 w-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        aria-label={`Remove image ${idx + 1}`}
                        onClick={() => setPastedImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-900 flex items-center justify-center shadow"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                ref={textareaRef}
                aria-label="Message input"
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submit();
                  }
                }}
                placeholder="Ask anything..."
                className="block w-full resize-none px-4 py-2.5 text-sm leading-5 max-h-[200px] overflow-y-auto bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none rtl-auto"
              />
            </div>
          </form>
        </div>
      </div>

      {/* Right Verbatim Active Textbooks Pane */}
      {showReader && (
        <aside className="hidden xl:flex flex-col w-96 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] h-full">
          <div className="flex items-center justify-between h-11 px-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
              <BookOpen className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {activeTextbooks.length > 1
                  ? `Active Textbooks (${activeTextbooks.length})`
                  : 'Verbatim Active Textbook'}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
            {activeTextbooks.length > 0 ? (
              activeTextbooks.map((tb, idx) => {
                const sections = extractTextbookSections(tb.content);
                return (
                  <div
                    key={tb.id}
                    className={`space-y-4 ${idx > 0 ? 'pt-6 border-t-2 border-slate-200 dark:border-slate-800' : ''}`}
                  >
                    <div className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {tb.title}
                        </h2>
                        <button
                          type="button"
                          disabled={extractingQuestions}
                          onClick={() => onExtractQuestionsFromTextbook(tb.id)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {extractingQuestions ? 'Extracting...' : 'Extract'}
                        </button>
                      </div>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                        {tb.subject_path}
                      </p>
                      {tb.domain_tags.length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tb.domain_tags.join(' · ')}
                        </p>
                      )}
                    </div>

                    {sections.length > 1 && (
                      <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Sections</p>
                        <ul className="space-y-1">
                          {sections.map((s) => (
                            <li key={s.id} className="text-xs text-slate-700 dark:text-slate-300 truncate">
                              {s.heading}{' '}
                              <span className="font-mono text-[11px] text-slate-400 tabular-nums">({s.word_count}w)</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <MarkdownText content={tb.content} className="text-xs leading-relaxed" />
                  </div>
                );
              })
            ) : (
              <div className="py-12 space-y-3 text-center">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No active textbooks
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  You are chatting directly with LLM State and My State. Check one or more textbooks in the sidebar to include them verbatim.
                </p>
                <button
                  type="button"
                  onClick={onOpenTextbooks}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Open Textbooks
                </button>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
