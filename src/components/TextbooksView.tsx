import React, { useState } from 'react';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import type { LearnerStore, Textbook } from '../../shared/types';
import { countWords, extractTextbookSections } from '../../shared/tagging';

interface TextbooksViewProps {
  store: LearnerStore;
  extracting: boolean;
  onCreate: (input: {
    title: string;
    content: string;
    activate: boolean;
  }) => Promise<void>;
  onUpdate: (id: string, patch: Partial<Textbook>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onExtractQuestions: (id: string) => Promise<void>;
}

export const TextbooksView: React.FC<TextbooksViewProps> = ({
  store,
  extracting,
  onCreate,
  onUpdate,
  onDelete,
  onExtractQuestions,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const startNew = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setShowForm(true);
  };

  const startEdit = (tb: Textbook) => {
    setEditingId(tb.id);
    setTitle(tb.title);
    setContent(tb.content);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    try {
      if (editingId) {
        await onUpdate(editingId, {
          title: title.trim(),
          content: content.trim(),
        });
      } else {
        await onCreate({
          title: title.trim(),
          content: content.trim(),
          activate: false,
        });
      }
      setShowForm(false);
      setEditingId(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 md:px-10 pt-16 pb-8 lg:py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Textbooks
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Active source material passes verbatim to Gemini Helium without Decision 2 filtering and is never tagged personal.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={startNew}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Textbook</span>
            </button>
          </div>
        </div>

        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] space-y-4"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {editingId ? 'Edit Textbook' : 'New Textbook'}
            </h2>
            <div>
              <label htmlFor="tb-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Title
              </label>
              <input
                id="tb-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. iPhone 16 Pro — Charging & USB-C Path"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rtl-auto"
              />
            </div>
            <div>
              <label htmlFor="tb-content" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Verbatim Content (Markdown headings supported)
              </label>
              <textarea
                id="tb-content"
                required
                rows={10}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="# Overview&#10;Paste full schematics notes, chapter text, or documentation..."
                className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rtl-auto"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Create Textbook'}
              </button>
            </div>
          </form>
        )}

        {store.textbooks.length === 0 ? (
          <div className="py-16 text-center space-y-3 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">No textbooks yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add a reference source or continue chatting in open LLM-only mode.
            </p>
            <button
              type="button"
              onClick={startNew}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-blue-600"
            >
              Add First Textbook
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
            {store.textbooks.map((tb) => {
              const secs = extractTextbookSections(tb.content);

              return (
                <div key={tb.id} className="py-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">{countWords(tb.content)} words</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{secs.length} sections</span>
                    </div>

                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {tb.title}
                    </h3>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {tb.subject_path}
                    </p>
                    {tb.domain_tags.length > 0 && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {tb.domain_tags.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={extracting}
                      onClick={() => onExtractQuestions(tb.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {extracting && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>Extract Questions</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(tb)}
                      aria-label={`Edit ${tb.title}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(tb.id)}
                      aria-label={`Delete ${tb.title}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800"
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
    </div>
  );
};
