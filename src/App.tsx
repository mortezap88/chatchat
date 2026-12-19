import React, { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  LearnerStore,
  QuestionStage,
  Textbook,
} from '../shared/types';
import { api } from './api';
import { Sidebar, type NavSection } from './components/Sidebar';
import { ChatView } from './components/ChatView';
import { TextbooksView } from './components/TextbooksView';
import { MyStateView } from './components/MyStateView';
import { QuestionsView } from './components/QuestionsView';
import { SettingsView } from './components/SettingsView';

export default function App() {
  const [store, setStore] = useState<LearnerStore | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [sending, setSending] = useState(false);
  const [interpreting, setInterpreting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Quick Save-to-Questions dialog state
  const [draftQuestion, setDraftQuestion] = useState<{
    prompt: string;
    answer: string;
    subject_paths: string[];
    tags: string[];
  } | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    let cancelled = false;
    api
      .getStore()
      .then((res) => {
        if (!cancelled) {
          setStore(res.store);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load workspace.');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Adaptive system theme (prefers-color-scheme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.classList.toggle('dark', mq.matches);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // Sync font scale
  useEffect(() => {
    if (!store) return;
    document.documentElement.style.setProperty('--app-font-scale', String((store.settings.font_scale || 100) / 100));
  }, [store?.settings.font_scale]);

  const runAction = async <T,>(fn: () => Promise<T>, onOk?: (res: T) => void) => {
    setErrorBanner(null);
    try {
      const res = await fn();
      onOk?.(res);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Operation failed.');
    }
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    await runAction(
      () => api.updateSettings(patch),
      (res) => setStore(res.store),
    );
  };

  const handleSendMessage = async (text: string, images?: Array<{ mime_type: string; data: string }>) => {
    if (!store) return;
    const prevStore = store;
    const tempUserId = `temp_u_${Date.now()}`;
    const tempAssistantId = `temp_a_${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempUserId,
      role: 'user',
      text,
      ...(images && images.length > 0 ? { images } : {}),
      timestamp: new Date().toISOString(),
      textbook_id: store.active_textbook_id,
    };
    setStore({
      ...store,
      active_chat: [...store.active_chat, optimisticMsg],
    });
    setSending(true);
    setErrorBanner(null);

    let streamedText = '';
    try {
      await api.sendChatStream(text, images, {
        onStart: (serverStore) => {
          setStore(serverStore);
        },
        onDelta: (chunk) => {
          streamedText += chunk;
          setSending(false);
          setStore((curr) => {
            if (!curr) return curr;
            const existingIdx = curr.active_chat.findIndex((m) => m.id === tempAssistantId);
            if (existingIdx >= 0) {
              const updated = [...curr.active_chat];
              updated[existingIdx] = { ...updated[existingIdx], text: streamedText };
              return { ...curr, active_chat: updated };
            }
            return {
              ...curr,
              active_chat: [
                ...curr.active_chat,
                {
                  id: tempAssistantId,
                  role: 'assistant',
                  text: streamedText,
                  timestamp: new Date().toISOString(),
                  textbook_id: curr.active_textbook_id,
                },
              ],
            };
          });
        },
        onDone: (finalStore) => {
          setStore(finalStore);
        },
      });
    } catch (err: unknown) {
      setStore(prevStore);
      setErrorBanner(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateChat = async () => {
    await runAction(
      () => api.createChatThread(),
      (res) => {
        setStore(res.store);
        setActiveSection('chat');
      },
    );
  };

  const handleSelectChat = async (id: string) => {
    await runAction(
      () => api.selectChatThread(id),
      (res) => {
        setStore(res.store);
        setActiveSection('chat');
      },
    );
  };

  const handleDeleteChat = async (id: string) => {
    await runAction(
      () => api.deleteChatThread(id),
      (res) => {
        setStore(res.store);
        showNotice('Chat deleted.');
      },
    );
  };

  const handleInterpret = async (clearChat: boolean) => {
    setInterpreting(true);
    try {
      await runAction(
        () => api.interpretSession(clearChat),
        (res) => {
          setStore(res.store);
          const s = res.session;
          const propCount = s.proposed_questions?.length ?? 0;
          const propNote =
            propCount > 0 ? `, ${propCount} question proposal${propCount === 1 ? '' : 's'}` : '';
          showNotice(
            `Session #${s.session_id} complete: ${s.added.length} added, ${s.changed.length} updated, ${s.rejected.length} rejected${propNote}.`,
          );
        },
      );
    } finally {
      setInterpreting(false);
    }
  };

  const handleAcceptProposal = async (sessionId: number, proposalId: string) => {
    await runAction(
      () => api.acceptProposedQuestion(sessionId, proposalId),
      (res) => {
        setStore(res.store);
        if (res.question) {
          showNotice(`Added Q#${res.question.id} to Question List (ready to review).`);
        }
      },
    );
  };

  const handleAcceptChatProposal = async (messageId: string, proposalId: string) => {
    await runAction(
      () => api.acceptChatProposedQuestion(messageId, proposalId),
      (res) => {
        setStore(res.store);
      },
    );
  };

  const handleToggleTextbook = async (id: string) => {
    if (!store) return;
    const prevStore = store;
    const current = Array.isArray(store.active_textbook_ids)
      ? store.active_textbook_ids
      : store.active_textbook_id
        ? [store.active_textbook_id]
        : [];
    const nextIds = current.includes(id)
      ? current.filter((x) => x !== id)
      : [...current, id];
    const nextThreads = (store.chat_threads ?? []).map((t) =>
      t.id === store.active_thread_id
        ? { ...t, textbook_ids: nextIds, textbook_id: nextIds[0] ?? null }
        : t,
    );
    setStore({
      ...store,
      active_textbook_ids: nextIds,
      active_textbook_id: nextIds[0] ?? null,
      chat_threads: nextThreads,
    });
    setErrorBanner(null);
    try {
      const res = await api.setActiveTextbooks(nextIds);
      setStore(res.store);
    } catch (err: unknown) {
      setStore(prevStore);
      setErrorBanner(err instanceof Error ? err.message : 'Operation failed.');
    }
  };

  const handleExtractQuestions = async (textbookId: string) => {
    setExtracting(true);
    try {
      await runAction(
        () => api.extractQuestions({ source: 'textbook', textbook_id: textbookId, count: 4 }),
        (res) => {
          setStore(res.store);
          showNotice(`Extracted ${res.created.length} questions into Question List.`);
        },
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleMoveQuestionStage = async (id: number, stage: QuestionStage) => {
    await runAction(
      () => api.moveQuestionStage(id, stage),
      (res) => {
        setStore(res.store);
      },
    );
  };

  const handleChatQuestionReview = async (
    id: number,
    messages: Array<{ role: 'user' | 'assistant'; text: string }>,
  ): Promise<{ replyText: string }> => {
    return api.chatQuestionReview(id, messages);
  };

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-[#f8fafc] dark:bg-[#0b0f17] text-sm text-slate-500">
        Loading Mnemos Atelier...
      </div>
    );
  }

  if (loadError || !store) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 p-6 bg-[#f8fafc] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100">
        <p className="text-sm font-medium">{loadError ?? 'Unable to load store.'}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full bg-[#f8fafc] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 overflow-hidden">
      <Sidebar
        store={store}
        activeSection={activeSection}
        mobileOpen={mobileMenuOpen}
        interpreting={interpreting}
        onSelectSection={setActiveSection}
        onToggleTextbook={handleToggleTextbook}
        onCreateChat={handleCreateChat}
        onSelectChat={handleSelectChat}
        onDeleteChat={handleDeleteChat}
        onInterpretSession={() => handleInterpret(false)}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="relative flex flex-col flex-1 min-w-0 h-full overflow-hidden">
        {/* Minimal floating corner menu button (mobile only) */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation menu"
          className="lg:hidden fixed top-2.5 left-3 z-40 p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Inline Error or Feedback Notice */}
        {errorBanner && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 pl-14 pr-5 lg:px-5 py-2.5 text-xs bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 shrink-0"
          >
            <span className="break-words">{errorBanner}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setErrorBanner(null)}
              className="p-0.5 hover:opacity-70 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 pl-14 pr-5 lg:px-5 py-2 text-xs bg-slate-900 text-white dark:bg-blue-600 shrink-0"
          >
            <span className="break-words">{notice}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNotice(null)}
              className="p-0.5 hover:opacity-70 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active View */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeSection === 'chat' && (
            <ChatView
              store={store}
              sending={sending}
              extractingQuestions={extracting}
              onSendMessage={handleSendMessage}
              onExtractQuestionsFromTextbook={handleExtractQuestions}
              onAcceptProposedQuestion={handleAcceptChatProposal}
              onOpenTextbooks={() => setActiveSection('textbooks')}
            />
          )}

          {activeSection === 'textbooks' && (
            <TextbooksView
              store={store}
              extracting={extracting}
              onCreate={async (input) => {
                await runAction(
                  () => api.createTextbook(input),
                  (res) => {
                    setStore(res.store);
                    showNotice(`Textbook "${res.textbook.title}" added.`);
                  },
                );
              }}
              onUpdate={async (id, patch: Partial<Textbook>) => {
                await runAction(
                  () => api.updateTextbook(id, patch),
                  (res) => {
                    setStore(res.store);
                    showNotice('Textbook updated.');
                  },
                );
              }}
              onDelete={async (id) => {
                await runAction(
                  () => api.deleteTextbook(id),
                  (res) => {
                    setStore(res.store);
                    showNotice('Textbook deleted.');
                  },
                );
              }}
              onExtractQuestions={handleExtractQuestions}
            />
          )}

          {activeSection === 'state' && (
            <MyStateView
              store={store}
              interpreting={interpreting}
              onInterpretNow={handleInterpret}
              onAcceptProposal={handleAcceptProposal}
              onOpenQuestions={() => setActiveSection('questions')}
              onCreateState={async ({ text, tags }) => {
                const res = await api.createState({
                  text,
                  tags,
                  scope: 'cognitive',
                  stance: 'fact',
                  source_type: 'manual',
                  subject_paths: [],
                });
                setStore(res.store);
                showNotice('Note saved to My State.');
              }}
              onUpdateState={async (id, { text, tags }) => {
                const res = await api.updateState(id, { text, tags });
                setStore(res.store);
                showNotice('Note updated.');
              }}
              onDeleteState={async (id) => {
                await runAction(
                  () => api.deleteState(id),
                  (res) => {
                    setStore(res.store);
                    showNotice('Note deleted.');
                  },
                );
              }}
            />
          )}

          {activeSection === 'questions' && (
            <QuestionsView
              store={store}
              onMoveStage={handleMoveQuestionStage}
              onChatReview={handleChatQuestionReview}
              onDelete={async (id) => {
                await runAction(
                  () => api.deleteQuestion(id),
                  (res) => {
                    setStore(res.store);
                  },
                );
              }}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              store={store}
              onUpdateSettings={handleUpdateSettings}
              onImportStore={async (incoming) => {
                await runAction(
                  () => api.importStore(incoming),
                  (res) => setStore(res.store),
                );
              }}
              onNotify={showNotice}
            />
          )}
        </main>
      </div>

      {/* Save-to-Questions Modal */}
      {draftQuestion && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save answer to Question List"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!draftQuestion.prompt.trim() || !draftQuestion.answer.trim()) return;
              await runAction(
                () =>
                  api.createQuestion({
                    prompt: draftQuestion.prompt,
                    answer: draftQuestion.answer,
                    source: 'chat_extracted',
                    subject_paths: draftQuestion.subject_paths,
                    tags: draftQuestion.tags,
                  }),
                (res) => {
                  setStore(res.store);
                  setDraftQuestion(null);
                  showNotice(`Saved Q#${res.question.id} to Question List.`);
                },
              );
            }}
            className="w-full max-w-lg p-6 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Save to Question List (SM-2)
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setDraftQuestion(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="modal-q-prompt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Question Prompt
              </label>
              <textarea
                id="modal-q-prompt"
                required
                rows={2}
                value={draftQuestion.prompt}
                onChange={(e) => setDraftQuestion({ ...draftQuestion, prompt: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 rtl-auto"
              />
            </div>
            <div>
              <label htmlFor="modal-q-answer" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Answer
              </label>
              <textarea
                id="modal-q-answer"
                required
                rows={4}
                value={draftQuestion.answer}
                onChange={(e) => setDraftQuestion({ ...draftQuestion, answer: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 rtl-auto"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDraftQuestion(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-blue-600"
              >
                Save Card
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
