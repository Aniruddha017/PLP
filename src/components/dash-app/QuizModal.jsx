import { useState, useEffect, useCallback } from 'react';
import {
  X,
  CheckCircle,
  CircleNotch,
  ArrowRight,
  ArrowLeft,
  Lightning,
  WarningCircle,
  Lightbulb,
  Check,
  Sparkle,
  ArrowClockwise,
} from '../icons';
import chatbotService from '../../services/chatbotService';
import journeyService from '../../services/journeyService';
import MarkdownRenderer from '../ui/MarkdownRenderer';

const DIFFICULTY_OPTIONS = [
  { id: 'easy', label: 'Easy', desc: 'Core definitions & intuition' },
  { id: 'medium', label: 'Medium', desc: 'AKTU / university exam level' },
  { id: 'hard', label: 'Hard', desc: 'GATE depth & edge cases' },
  { id: 'mixed', label: 'Mixed', desc: 'Progressive Easy → Hard' },
];

const COUNT_OPTIONS = [
  { value: 6, label: '6 Qs', desc: 'Quick' },
  { value: 8, label: '8 Qs', desc: 'Standard' },
  { value: 12, label: '12 Qs', desc: 'Deep Dive' },
];

const TYPE_LABELS = {
  mcq: 'Single Choice',
  msq: 'Multi-Select',
  true_false: 'True / False',
  fill_blank: 'Fill in the Blank',
  code_output: 'Code Output',
};

const DIFF_BADGE_STYLES = {
  easy: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  hard: 'bg-rose-50 text-rose-700 border-rose-200',
};

const isQuestionAnswered = (q, ans) => {
  if (!ans) return false;
  if (q.question_type === 'msq') {
    return Array.isArray(ans.selected_option_indices) && ans.selected_option_indices.length > 0;
  }
  if (q.question_type === 'fill_blank' || (q.question_type === 'code_output' && (!q.options || q.options.length === 0))) {
    return Boolean(ans.text_answer && ans.text_answer.trim().length > 0);
  }
  return ans.selected_option_index !== undefined && ans.selected_option_index !== null;
};

export const QuizModal = ({
  isOpen,
  onClose,
  subject = 'Computer Science',
  topic = 'General Inquiry',
  conversationId = null,
  checkpointConfig = null, // { courseCode, mode: 'topic'|'weak_area'|'pyq'|'revision'|'gate', unitNumber, topicName, autoStart }
  onAskTutor,
  onAssessmentComplete,
}) => {
  const isCheckpointMode = Boolean(checkpointConfig?.courseCode);
  const cpMode = checkpointConfig?.mode || 'topic';
  const [phase, setPhase] = useState('setup'); // 'setup' | 'quiz' | 'results'
  const [difficulty, setDifficulty] = useState(cpMode === 'gate' || cpMode === 'pyq' ? 'mixed' : 'medium');
  const [questionCount, setQuestionCount] = useState(cpMode === 'gate' ? 12 : 8);

  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealedHints, setRevealedHints] = useState({});

  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const startQuizInternal = useCallback(
    async (cfg = checkpointConfig, countOverride = questionCount, diffOverride = difficulty) => {
      setPhase('quiz');
      setLoading(true);
      setError('');
      setResult(null);
      setAnswers({});
      setCurrentIdx(0);
      setRevealedHints({});

      try {
        if (cfg?.courseCode) {
          const data = await journeyService.generateCheckpointAssessment({
            courseCode: cfg.courseCode,
            mode: cfg.mode || 'topic',
            unitNumber: cfg.unitNumber ?? null,
            topicName: cfg.topicName || null,
            questionCount: countOverride,
          });
          setQuestions(data.questions || []);
        } else {
          const data = await chatbotService.generateQuiz({
            subject,
            topic,
            difficulty: diffOverride,
            questionCount: countOverride,
            conversationId,
          });
          setQuestions(data.questions || []);
        }
      } catch (err) {
        console.warn('Could not generate quiz:', err);
        setError('Failed to generate diagnostic quiz. Make sure the API server (npm run dev:api) is running.');
      } finally {
        setLoading(false);
      }
    },
    [checkpointConfig, questionCount, difficulty, subject, topic, conversationId]
  );

  // Reset modal state whenever opened for a topic or checkpoint
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const nextCount = checkpointConfig?.mode === 'gate' ? 12 : checkpointConfig?.mode === 'revision' ? 5 : 8;
    const nextDiff = checkpointConfig?.mode === 'gate' || checkpointConfig?.mode === 'pyq' ? 'mixed' : 'medium';

    const init = async () => {
      await Promise.resolve();
      if (cancelled) return;
      setDifficulty(nextDiff);
      setQuestionCount(nextCount);
      setPhase(checkpointConfig?.autoStart ? 'quiz' : 'setup');
      setQuestions([]);
      setAnswers({});
      setCurrentIdx(0);
      setRevealedHints({});
      setResult(null);
      setError('');
      setLoading(false);
      setEvaluating(false);
      if (checkpointConfig?.autoStart && checkpointConfig?.courseCode) {
        startQuizInternal(checkpointConfig, nextCount, 'mixed');
      }
    };
    init();

    return () => {
      cancelled = true;
    };
  }, [isOpen, subject, topic, checkpointConfig, startQuizInternal]);

  if (!isOpen) return null;

  const startQuiz = () => startQuizInternal(checkpointConfig, questionCount, difficulty);

  const handleSelectSingle = (questionId, optionIndex) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { selected_option_index: optionIndex },
    }));
  };

  const handleToggleMulti = (questionId, optionIndex) => {
    setAnswers((prev) => {
      const existing = prev[questionId]?.selected_option_indices || [];
      const next = existing.includes(optionIndex)
        ? existing.filter((i) => i !== optionIndex)
        : [...existing, optionIndex];
      return {
        ...prev,
        [questionId]: { selected_option_indices: next },
      };
    });
  };

  const handleTextChange = (questionId, text) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: { text_answer: text },
    }));
  };

  const answeredCount = questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length;

  const handleSubmit = async () => {
    if (answeredCount < questions.length) {
      const firstUnanswered = questions.findIndex((q) => !isQuestionAnswered(q, answers[q.id]));
      if (firstUnanswered !== -1) setCurrentIdx(firstUnanswered);
      setError(`Please answer all ${questions.length} questions before submitting (${answeredCount}/${questions.length} answered).`);
      return;
    }

    setEvaluating(true);
    setError('');

    try {
      const studentAnswers = questions.map((q) => {
        const ans = answers[q.id] || {};
        return {
          question_id: Number(q.id),
          selected_option_index: ans.selected_option_index ?? null,
          selected_option_indices: ans.selected_option_indices ?? [],
          text_answer: ans.text_answer ?? null,
        };
      });

      let res;
      if (isCheckpointMode) {
        res = await journeyService.evaluateCheckpointAssessment({
          courseCode: checkpointConfig.courseCode,
          mode: checkpointConfig.mode || 'topic',
          topicName: checkpointConfig.topicName || topic,
          questions,
          studentAnswers,
        });
      } else {
        res = await chatbotService.evaluateQuiz({
          subject,
          topic,
          questions,
          studentAnswers,
          conversationId,
        });
      }

      setResult(res);
      setPhase('results');
      onAssessmentComplete?.(res);
    } catch (err) {
      console.warn('Could not evaluate quiz:', err);
      setError('Evaluation error. Please try again.');
    } finally {
      setEvaluating(false);
    }
  };

  const currentQuestion = questions[currentIdx];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs select-none">
      <div className="relative w-full max-w-2xl max-h-[92vh] rounded-3xl bg-white p-5 sm:p-7 shadow-2xl border border-zinc-200/90 text-left flex flex-col overflow-hidden animate-fadeIn">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-100 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-white shadow-2xs shrink-0">
              <Lightning size={18} weight="fill" />
            </span>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-zinc-500 uppercase tracking-wider">
                <span className="truncate">{subject}</span>
                <span>•</span>
                <span>Adaptive Assessment</span>
              </div>
              <h3 className="font-display font-bold text-base sm:text-lg text-zinc-900 leading-tight truncate">
                {topic}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {/* PHASE 1: SETUP */}
        {phase === 'setup' && (
          <div className="mt-5 flex-1 overflow-y-auto space-y-6 pr-1">
            <div>
              <label className="block text-xs font-bold text-zinc-800 uppercase tracking-wider mb-2.5">
                Select Difficulty Level
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {DIFFICULTY_OPTIONS.map((opt) => {
                  const isSelected = difficulty === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDifficulty(opt.id)}
                      className={`p-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-zinc-900 bg-zinc-900 text-white shadow-xs'
                          : 'border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:border-zinc-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm">{opt.label}</span>
                        {isSelected && <Check size={14} weight="bold" className="text-emerald-400" />}
                      </div>
                      <p className={`text-[11px] mt-1 ${isSelected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-800 uppercase tracking-wider mb-2.5">
                Number of Questions
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {COUNT_OPTIONS.map((opt) => {
                  const isSelected = questionCount === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setQuestionCount(opt.value)}
                      className={`p-3 rounded-2xl border text-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-zinc-900 bg-zinc-900 text-white shadow-xs'
                          : 'border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:border-zinc-300'
                      }`}
                    >
                      <div className="font-bold text-sm">{opt.label}</div>
                      <div className={`text-[10.5px] mt-0.5 ${isSelected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-600 leading-relaxed">
              <span className="font-semibold text-zinc-900">Included Question Formats:</span>{' '}
              Single Choice (MCQ), Multi-Select (MSQ), True/False, Fill in the Blank, and Code Output traces.
            </div>
          </div>
        )}

        {/* PHASE 2: QUIZ */}
        {phase === 'quiz' && (
          <div className="mt-4 flex-1 overflow-y-auto space-y-4 pr-1">
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center text-center gap-3 text-zinc-500 text-xs">
                <CircleNotch size={24} className="animate-spin text-zinc-900" />
                <span>
                  Generating {questionCount} {difficulty} questions for {topic}...
                </span>
              </div>
            ) : error && questions.length === 0 ? (
              <div className="py-12 px-4 flex flex-col items-center justify-center text-center gap-3">
                <p className="text-rose-600 text-xs font-medium max-w-sm leading-relaxed">{error}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPhase('setup')}
                    className="px-4 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={startQuiz}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : currentQuestion ? (
              <>
                {/* Progress & Question Navigator */}
                <div className="space-y-2.5">
                  <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-zinc-900 transition-all duration-200"
                      style={{ width: `${Math.round(((currentIdx + 1) / questions.length) * 100)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {questions.map((q, idx) => {
                      const answered = isQuestionAnswered(q, answers[q.id]);
                      const isCurrent = idx === currentIdx;
                      return (
                        <button
                          key={q.id || idx}
                          type="button"
                          onClick={() => {
                            setError('');
                            setCurrentIdx(idx);
                          }}
                          className={`h-7 min-w-7 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border ${
                            isCurrent
                              ? 'bg-zinc-900 text-white border-zinc-900'
                              : answered
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-zinc-50 text-zinc-500 border-zinc-200 hover:border-zinc-300'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {error && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                    {error}
                  </div>
                )}

                {/* Active Question Card */}
                <div className="p-5 rounded-2xl border border-zinc-200/80 bg-zinc-50/50 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-zinc-500">
                        Question {currentIdx + 1} of {questions.length}
                      </span>
                      <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-zinc-200/70 text-zinc-800">
                        {TYPE_LABELS[currentQuestion.question_type] || 'Single Choice'}
                      </span>
                      {currentQuestion.co_tag && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-zinc-900 text-white">
                          Unit {currentQuestion.unit_number || 1} • {currentQuestion.co_tag} • {currentQuestion.bloom_level || 'K2'}
                        </span>
                      )}
                      {currentQuestion.exam_session && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                          {currentQuestion.exam_session} ({currentQuestion.marks || 2}M)
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full border capitalize ${
                        DIFF_BADGE_STYLES[currentQuestion.difficulty] || DIFF_BADGE_STYLES.medium
                      }`}
                    >
                      {currentQuestion.difficulty || 'medium'}
                    </span>
                  </div>

                  <div className="font-sans font-semibold text-xs sm:text-sm text-zinc-900 leading-relaxed">
                    <MarkdownRenderer content={currentQuestion.question} />
                  </div>

                  {currentQuestion.code_snippet && (
                    <pre className="p-3.5 rounded-xl bg-zinc-950 text-zinc-100 font-mono text-xs overflow-x-auto leading-relaxed border border-zinc-800">
                      <code>{currentQuestion.code_snippet}</code>
                    </pre>
                  )}

                  {/* Type-specific Answer Controls */}
                  {currentQuestion.question_type === 'fill_blank' ||
                  (currentQuestion.question_type === 'code_output' &&
                    (!currentQuestion.options || currentQuestion.options.length === 0)) ? (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-zinc-500">
                        Your Answer
                      </label>
                      <input
                        type="text"
                        value={answers[currentQuestion.id]?.text_answer || ''}
                        onChange={(e) => handleTextChange(currentQuestion.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && currentIdx < questions.length - 1) {
                            setCurrentIdx((i) => i + 1);
                          }
                        }}
                        placeholder="Type your concise answer (e.g. O(log n), 42)..."
                        className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm font-mono text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900"
                      />
                    </div>
                  ) : currentQuestion.question_type === 'msq' ? (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium text-zinc-500">
                        Select all options that apply:
                      </p>
                      {currentQuestion.options.map((opt, optIdx) => {
                        const selectedList = answers[currentQuestion.id]?.selected_option_indices || [];
                        const isSelected = selectedList.includes(optIdx);
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => handleToggleMulti(currentQuestion.id, optIdx)}
                            className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-zinc-900 text-white border-zinc-900 font-medium shadow-2xs'
                                : 'bg-white border-zinc-200/80 hover:border-zinc-300 text-zinc-700'
                            }`}
                          >
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded border shrink-0 ${
                                isSelected
                                  ? 'bg-white text-zinc-900 border-white'
                                  : 'border-zinc-300 text-transparent'
                              }`}
                            >
                              <Check size={11} weight="bold" />
                            </span>
                            <span className="flex-1 leading-snug">
                              <MarkdownRenderer content={opt} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {currentQuestion.options.map((opt, optIdx) => {
                        const isSelected = answers[currentQuestion.id]?.selected_option_index === optIdx;
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => handleSelectSingle(currentQuestion.id, optIdx)}
                            className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-zinc-900 text-white border-zinc-900 font-medium shadow-2xs'
                                : 'bg-white border-zinc-200/80 hover:border-zinc-300 text-zinc-700'
                            }`}
                          >
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full border text-[9.5px] font-bold shrink-0 ${
                                isSelected
                                  ? 'bg-white text-zinc-900 border-white'
                                  : 'border-zinc-300 text-zinc-500'
                              }`}
                            >
                              {currentQuestion.question_type === 'true_false'
                                ? opt.charAt(0)
                                : String.fromCharCode(65 + optIdx)}
                            </span>
                            <span className="flex-1 leading-snug">
                              <MarkdownRenderer content={opt} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Optional Hint */}
                  {currentQuestion.hint && (
                    <div className="pt-1">
                      {revealedHints[currentQuestion.id] ? (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-[11.5px] flex items-start gap-2">
                          <Lightbulb size={15} weight="fill" className="text-amber-600 shrink-0 mt-0.5" />
                          <span>{currentQuestion.hint}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedHints((prev) => ({ ...prev, [currentQuestion.id]: true }))
                          }
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          <Lightbulb size={13} />
                          <span>Need a hint?</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* PHASE 3: RESULTS */}
        {phase === 'results' && result && (
          <div className="mt-4 flex-1 overflow-y-auto space-y-5 pr-1">
            <div className="p-4 rounded-2xl bg-zinc-900 text-white space-y-2 shadow-sm animate-fadeIn">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                  Assessment Results
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-white/15 text-white">
                  Score: {result.score} / {result.total} ({result.percentage}%)
                </span>
              </div>
              <p className="text-xs sm:text-sm text-zinc-100 leading-relaxed">
                {result.feedback_summary}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
                <span>
                  Updated Topic Mastery:{' '}
                  <strong className="font-mono text-white text-xs">{result.new_mastery_percentage}%</strong>
                </span>
                {result.conceptual_pct !== undefined && (
                  <span>
                    Conceptual (K1–K2):{' '}
                    <strong className="font-mono text-emerald-300">{Math.round(result.conceptual_pct)}%</strong>
                  </span>
                )}
                {result.applied_pct !== undefined && (
                  <span>
                    Applied (K3–K6):{' '}
                    <strong className="font-mono text-amber-300">{Math.round(result.applied_pct)}%</strong>
                  </span>
                )}
                {result.readiness_verdict && (
                  <span className="px-2 py-0.5 rounded-full bg-white/15 text-white font-semibold">
                    {result.readiness_verdict}
                  </span>
                )}
                {Number(result.mistakes_logged || 0) > 0 && (
                  <span className="text-rose-300 font-medium">
                    +{result.mistakes_logged} saved to Mistake Bank
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {result.details?.map((detail, idx) => (
                <div
                  key={detail.question_id || idx}
                  className="p-4 rounded-2xl border border-zinc-200/80 bg-zinc-50/50 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {detail.is_correct ? (
                        <span className="text-emerald-600 font-bold flex items-center gap-1">
                          <CheckCircle size={15} weight="fill" /> Q{idx + 1} Correct
                        </span>
                      ) : (
                        <span className="text-rose-600 font-bold flex items-center gap-1">
                          <WarningCircle size={15} weight="fill" /> Q{idx + 1} Incorrect
                        </span>
                      )}
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-200/70 text-zinc-700">
                        {TYPE_LABELS[detail.question_type] || 'Single Choice'}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border capitalize ${
                        DIFF_BADGE_STYLES[detail.difficulty] || DIFF_BADGE_STYLES.medium
                      }`}
                    >
                      {detail.difficulty || 'medium'}
                    </span>
                  </div>

                  <div className="font-semibold text-zinc-900">
                    <MarkdownRenderer content={detail.question} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px]">
                    <div className="p-2 rounded-xl bg-white border border-zinc-200">
                      <span className="text-zinc-400 block text-[10px] uppercase font-bold">Your Answer</span>
                      <span className={detail.is_correct ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                        {detail.user_answer_display || 'No answer'}
                      </span>
                    </div>
                    {!detail.is_correct && (
                      <div className="p-2 rounded-xl bg-emerald-50/60 border border-emerald-200">
                        <span className="text-emerald-700 block text-[10px] uppercase font-bold">Correct Answer</span>
                        <span className="text-emerald-900 font-semibold">
                          {detail.correct_answer_display}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="text-[11.5px] leading-relaxed text-zinc-600">{detail.explanation}</p>

                  {detail.formula && (
                    <div className="pt-0.5 font-mono text-[11px] font-semibold text-zinc-800">
                      Formula: <MarkdownRenderer content={detail.formula} />
                    </div>
                  )}

                  {!detail.is_correct && onAskTutor && (
                    <button
                      type="button"
                      onClick={() => {
                        onAskTutor(
                          `I missed this ${topic} question in my quiz: "${detail.question}". My answer was "${detail.user_answer_display}", and the correct answer is "${detail.correct_answer_display}". Can you explain why step by step?`
                        );
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-800 hover:text-black underline underline-offset-2 pt-1 cursor-pointer"
                    >
                      <Sparkle size={12} weight="fill" />
                      <span>Ask AI Tutor to explain</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="mt-4 pt-3 border-t border-zinc-100 shrink-0 flex items-center justify-between gap-2">
          {phase === 'setup' && (
            <>
              <span className="text-[11px] text-zinc-400 font-medium">
                {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} • {questionCount} questions
              </span>
              <button
                type="button"
                onClick={startQuiz}
                className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <span>Start Assessment</span>
                <ArrowRight size={13} weight="bold" />
              </button>
            </>
          )}

          {phase === 'quiz' && !loading && questions.length > 0 && (
            <>
              <span className="text-[11px] text-zinc-400 font-medium">
                {answeredCount} of {questions.length} answered
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="px-3 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 disabled:opacity-40 text-zinc-700 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                >
                  <ArrowLeft size={13} weight="bold" />
                  <span>Prev</span>
                </button>

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Next</span>
                    <ArrowRight size={13} weight="bold" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={handleSubmit}
                    className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black disabled:opacity-40 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    {evaluating ? (
                      <>
                        <CircleNotch size={14} className="animate-spin" />
                        <span>Grading...</span>
                      </>
                    ) : (
                      <>
                        <span>Submit Assessment</span>
                        <ArrowRight size={13} weight="bold" />
                      </>
                    )}
                  </button>
                )}
              </div>
            </>
          )}

          {phase === 'results' && (
            <>
              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="px-3.5 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <ArrowClockwise size={13} weight="bold" />
                <span>New Quiz</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuizModal;
