import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, ExternalLink, Trash2, XCircle } from 'lucide-react';
import type { QuestionItem } from '../types/question';
import { EXAM_CATEGORIES } from '../types/question';

interface QuestionCardProps {
  question: QuestionItem;
  index?: number;
  onDelete?: (id: string) => void;
  onToggleVerify?: (id: string, verified: boolean) => void;
  compact?: boolean;
}

const BANGLA_OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ'];

export function QuestionCard({
  question,
  index,
  onDelete,
  onToggleVerify,
  compact = false,
}: QuestionCardProps) {
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [showSolution, setShowSolution] = useState(false);

  const categoryLabel =
    EXAM_CATEGORIES.find((c) => c.id === question.level)?.label ?? question.level;

  const handleOptionClick = (optIdx: number) => {
    setSelectedOption(optIdx);
    setShowSolution(true);
  };

  return (
    <article className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 transition-colors hover:border-slate-300">
      {/* Unboxed Metadata Line (Zero-Pill Discipline) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {typeof index === 'number' && (
            <span className="font-mono tabular-nums font-semibold text-slate-800">
              {String(index + 1).padStart(2, '0')}.
            </span>
          )}
          <span className="font-semibold text-slate-900">
            {question.batch ?? (question.level === 'SSC' ? 'SSC' : 'HSC')}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-slate-700">{question.department ?? 'Common'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-emerald-700">{categoryLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-700 font-medium">{question.subject}</span>
          <span aria-hidden="true">·</span>
          <span>{question.board}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{question.year > 0 ? question.year : 'Corpus'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-slate-700">{question.type}</span>
          {question.chapter && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[220px]" title={question.chapter}>
                {question.chapter}
              </span>
            </>
          )}
        </div>

        {!compact && (
          <div className="flex items-center gap-3 shrink-0">
            {question.sourceUrl && (
              <a
                href={question.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-700 transition-colors whitespace-nowrap"
                title={question.sourceTitle || question.sourceUrl}
              >
                <span>Source</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {onToggleVerify && (
              <button
                type="button"
                onClick={() => onToggleVerify(question.id, !question.verified)}
                className={`text-xs font-medium transition-colors whitespace-nowrap ${
                  question.verified
                    ? 'text-emerald-700 hover:text-emerald-800'
                    : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                {question.verified ? 'Verified' : 'Mark Verified'}
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(question.id)}
                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                aria-label="Delete question"
                title="Delete question"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* MCQ Body */}
      {question.type === 'MCQ' && (
        <div className="mt-4 space-y-4">
          <p className="text-[15.5px] leading-relaxed font-medium text-slate-900">
            {question.questionText}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(question.options ?? []).map((opt, idx) => {
              const isSelected = selectedOption === idx;
              const isCorrect = question.correctOptionIndex === idx;
              const hasAnswered = selectedOption !== null;

              let optionStyle =
                'border-slate-200 bg-slate-50/50 text-slate-800 hover:bg-slate-100/80 hover:border-slate-300';
              if (hasAnswered) {
                if (isCorrect) {
                  optionStyle = 'border-emerald-500 bg-emerald-50/70 text-emerald-950 font-medium';
                } else if (isSelected && !isCorrect) {
                  optionStyle = 'border-red-400 bg-red-50/70 text-red-900';
                } else {
                  optionStyle = 'border-slate-200 bg-white text-slate-500';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleOptionClick(idx)}
                  className={`flex items-center justify-between gap-3 text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors ${optionStyle}`}
                >
                  <span className="flex items-start gap-2.5">
                    <span className="font-semibold text-slate-500 shrink-0">
                      {BANGLA_OPTION_LABELS[idx] ?? idx + 1})
                    </span>
                    <span className="leading-snug">{opt}</span>
                  </span>

                  {hasAnswered && isCorrect && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Correct</span>
                    </span>
                  )}
                  {hasAnswered && isSelected && !isCorrect && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 shrink-0">
                      <XCircle className="w-4 h-4" />
                      <span>Wrong</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-1 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowSolution((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              <span>{showSolution ? 'Hide Solution' : 'Show Answer & Solution'}</span>
              {showSolution ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {selectedOption !== null && (
              <button
                type="button"
                onClick={() => {
                  setSelectedOption(null);
                  setShowSolution(false);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 transition-colors"
              >
                Reset Choice
              </button>
            )}
          </div>

          {showSolution && (
            <div className="pt-3 border-t border-slate-100 text-sm text-slate-700 space-y-1">
              <p className="font-semibold text-emerald-800">
                সঠিক উত্তর: {BANGLA_OPTION_LABELS[question.correctOptionIndex ?? 0]}){' '}
                {question.options?.[question.correctOptionIndex ?? 0]}
              </p>
              {question.explanation && (
                <p className="text-slate-600 leading-relaxed">{question.explanation}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* CQ (Creative Question / সৃজনশীল) Body */}
      {question.type === 'CQ' && (
        <div className="mt-4 space-y-4">
          <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-4">
            <div className="text-xs font-semibold text-slate-500 mb-1.5">উদ্দীপক (Stem)</div>
            <p className="text-[15px] leading-relaxed text-slate-900">{question.stem}</p>
          </div>

          <div className="divide-y divide-slate-100">
            {(question.subQuestions ?? []).map((sub, idx) => (
              <div key={idx} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-4">
                  <p className="text-sm text-slate-900 leading-relaxed">
                    <span className="font-semibold text-slate-950 mr-1.5">{sub.label})</span>
                    {sub.prompt}
                  </p>
                  <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    {sub.marks} Marks
                  </span>
                </div>
                {showSolution && (
                  <p className="mt-2 pl-4 text-sm text-emerald-900 bg-emerald-50/50 py-2 px-3 rounded-md">
                    <span className="font-semibold">উত্তর: </span>
                    {sub.answer}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowSolution((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              <span>{showSolution ? 'Hide Model Answers' : 'Show Model Answers (ক–ঘ)'}</span>
              {showSolution ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Written (BUET / DU Written) Body */}
      {question.type === 'Written' && (
        <div className="mt-4 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <p className="text-[15.5px] leading-relaxed font-medium text-slate-900">
              {question.writtenPrompt}
            </p>
            <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
              {question.writtenMarks ?? 10} Marks
            </span>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowSolution((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors"
            >
              <span>{showSolution ? 'Hide Worked Solution' : 'Show Worked Solution'}</span>
              {showSolution ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {showSolution && (
            <div className="pt-3 border-t border-slate-100 text-sm text-slate-700 leading-relaxed bg-emerald-50/40 p-3.5 rounded-lg">
              <span className="font-semibold text-emerald-900 block mb-1">সমাধান:</span>
              {question.writtenAnswer}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
