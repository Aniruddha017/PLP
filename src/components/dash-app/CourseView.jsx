import { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../auth/AuthContext';
import MarkdownRenderer from '../ui/MarkdownRenderer';
import { InputBar } from './InputBar';
import { getTopicContent } from '../../data/courseContent';
import courseNotesService from '../../services/courseNotesService';
import syllabusService from '../../services/syllabusService';
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChatCircleDots,
  Check,
  CheckCircle,
  CircleNotch,
  FileText,
  Lightbulb,
  Lightning,
  Sparkle,
  TrendUp,
  WarningCircle,
  X,
} from '../icons';

function normalizeTopicKey(name) {
  return (name || '').trim().toLowerCase();
}

export const CourseView = ({
  course,
  initialTopicName = null,
  topicMasteryList = [],
  conversations = [],
  messagesByChat = {},
  isThinking = false,
  onBack,
  onToggleTopicComplete,
  onUnitGuideGenerated,
  onAskTutorInCourse,
}) => {
  const { user } = useAuth();

  // Flatten all topics from units for easy lookup
  const allTopics = useMemo(
    () =>
      (course?.units || []).flatMap((u) =>
        (u.topics || []).map((t) => ({
          ...(typeof t === 'string' ? { topic_name: t } : t),
          unitTitle: u.title,
          unitNumber: u.unit_number,
          unitId: u.id || null,
        }))
      ),
    [course]
  );

  const [selectedTopicName, setSelectedTopicName] = useState(() => {
    if (initialTopicName && allTopics.some((t) => t.topic_name === initialTopicName)) {
      return initialTopicName;
    }
    return allTopics[0]?.topic_name || '';
  });

  const [activeTab, setActiveTab] = useState('notes'); // 'notes' | 'formulas' | 'flashcards' | 'quiz' | 'my-notes'
  const [generatingUnitId, setGeneratingUnitId] = useState(null);
  const [unitGenError, setUnitGenError] = useState('');

  // Flashcards state
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Client-side Self-Check Quiz state
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  // Personal Student Notes state
  const [studentNotes, setStudentNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);

  // Opt-in AI Tutor Side Drawer
  const [tutorDrawerOpen, setTutorDrawerOpen] = useState(false);
  const drawerBottomRef = useRef(null);

  const activeTopic =
    allTopics.find((t) => t.topic_name === selectedTopicName) || allTopics[0] || null;

  const content = useMemo(
    () => getTopicContent(course?.subjectName || 'Computer Science', activeTopic),
    [course?.subjectName, activeTopic]
  );

  // Mastery & syllabus-reading lookup helpers (explicit separation)
  const getTopicRecord = (topicName) => {
    const key = normalizeTopicKey(topicName);
    return topicMasteryList.find((m) => normalizeTopicKey(m.name) === key) || null;
  };

  const getTopicMastery = (topicName) => {
    return getTopicRecord(topicName)?.mastery ?? 0;
  };

  const isTopicStudied = (topicName) => {
    const rec = getTopicRecord(topicName);
    return Boolean(rec?.syllabusCompleted || (rec?.mastery ?? 0) >= 70);
  };

  const completedCount = allTopics.filter((t) => isTopicStudied(t.topic_name)).length;
  const courseProgressPct =
    allTopics.length > 0 ? Math.round((completedCount / allTopics.length) * 100) : 0;

  const currentTopicMastery = activeTopic ? getTopicMastery(activeTopic.topic_name) : 0;
  const isCurrentTopicComplete = activeTopic ? isTopicStudied(activeTopic.topic_name) : false;

  // Load personal notes lazily when the My Notes tab is opened
  useEffect(() => {
    if (activeTab !== 'my-notes' || !course?.subjectName || !activeTopic?.topic_name) return;
    let cancelled = false;
    courseNotesService
      .getTopicNotes(user?.id, course.subjectName, activeTopic.topic_name)
      .then((text) => {
        if (!cancelled) {
          setStudentNotes(text);
          setNotesSaved(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, user?.id, course?.subjectName, activeTopic?.topic_name]);

  // Existing Tutor conversation lookup (session reuse — zero duplicate chats!)
  const existingTutorConv =
    course?.subjectName && activeTopic?.topic_name
      ? conversations.find(
          (c) =>
            c.chat_type === 'subject_topic' &&
            normalizeTopicKey(c.subject) === normalizeTopicKey(course.subjectName) &&
            normalizeTopicKey(c.topic || c.title) === normalizeTopicKey(activeTopic.topic_name)
        ) || null
      : null;

  const tutorMessages = existingTutorConv ? messagesByChat[existingTutorConv.id] || [] : [];

  useEffect(() => {
    if (tutorDrawerOpen) {
      drawerBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [tutorDrawerOpen, tutorMessages.length, isThinking]);

  const handleSelectTopic = (topicName) => {
    setSelectedTopicName(topicName);
    setCardIndex(0);
    setIsFlipped(false);
    setSelectedAnswers({});
    setQuizSubmitted(false);
    setUnitGenError('');
  };

  const handleGenerateUnitGuide = async (unitId) => {
    if (!unitId) return;
    setGeneratingUnitId(unitId);
    setUnitGenError('');
    try {
      const updatedUnit = await syllabusService.generateUnitGuide(unitId);
      onUnitGuideGenerated?.(course.syllabusId, updatedUnit);
    } catch (err) {
      setUnitGenError(err.message || 'Could not generate unit guide.');
    } finally {
      setGeneratingUnitId(null);
    }
  };

  const handleSaveNotes = async () => {
    if (!course?.subjectName || !activeTopic?.topic_name) return;
    setSavingNotes(true);
    await courseNotesService.saveTopicNotes(
      user?.id,
      course.subjectName,
      activeTopic.topic_name,
      studentNotes
    );
    setSavingNotes(false);
    setNotesSaved(true);
    setTimeout(() => setNotesSaved(false), 2500);
  };

  const flashcards = Array.isArray(content?.flashcards) ? content.flashcards : [];
  const quizQuestions = Array.isArray(content?.quiz) ? content.quiz : [];
  const formulas = Array.isArray(content?.formulas) ? content.formulas : [];

  const quizScore = quizQuestions.reduce((acc, q, idx) => {
    return acc + (selectedAnswers[idx] === q.correct_index ? 1 : 0);
  }, 0);

  const handleSubmitSelfCheck = () => {
    setQuizSubmitted(true);
    if (
      quizQuestions.length > 0 &&
      quizScore / quizQuestions.length >= 0.7 &&
      !isCurrentTopicComplete
    ) {
      onToggleTopicComplete?.(course.subjectName, activeTopic.topic_name, true);
    }
  };

  if (!course || allTopics.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-zinc-500 text-xs">
        <p>No topics found in this course.</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-3 px-4 py-2 rounded-xl bg-zinc-900 text-white font-semibold cursor-pointer"
        >
          Back to Subjects
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-white overflow-hidden select-text text-left relative">
      {/* Top Course Header */}
      <div className="border-b border-zinc-200/80 bg-[#FAFAFA] px-4 sm:px-6 py-3 shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 hover:border-zinc-400 text-xs font-semibold text-zinc-700 hover:text-zinc-900 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft size={13} weight="bold" />
            <span>Subjects</span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display font-bold text-sm sm:text-base text-zinc-900 truncate">
                {course.subjectName}
              </h1>
              {course.courseCode && (
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-zinc-200/70 text-zinc-700">
                  {course.courseCode}
                </span>
              )}
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                {completedCount} / {allTopics.length} Studied ({courseProgressPct}%)
              </span>
              {currentTopicMastery > 0 ? (
                <span className="text-[11px] font-mono font-semibold text-zinc-700 bg-zinc-100 border border-zinc-200 px-2 py-0.5 rounded-full">
                  Verified Mastery: {currentTopicMastery}%
                </span>
              ) : isCurrentTopicComplete ? (
                <span className="text-[10.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  Read Only • Verify in Quiz/Progress
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTutorDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <ChatCircleDots size={14} weight="bold" />
            <span>Stuck? Ask Tutor</span>
          </button>
        </div>
      </div>

      {/* Course Progress Thin Bar */}
      <div className="h-1 w-full bg-zinc-100 shrink-0">
        <div
          className="h-full bg-emerald-500 transition-all duration-500"
          style={{ width: `${courseProgressPct}%` }}
        />
      </div>

      {/* Main Split: Left Chapter Rail + Right Reading Pane */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Chapter Outline */}
        <aside className="hidden md:flex w-72 shrink-0 border-r border-zinc-200/80 bg-[#FAFAFA] flex-col overflow-y-auto p-4 space-y-5">
          {(course.units || []).map((unit) => {
            const unitTopics = unit.topics || [];
            const hasUncached =
              course.type === 'syllabus' &&
              unit.id &&
              unitTopics.some((t) => !t.cached_content);

            return (
              <div key={unit.id || unit.unit_number} className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-500 truncate">
                    {unit.title}
                  </span>
                  {hasUncached && (
                    <button
                      type="button"
                      onClick={() => handleGenerateUnitGuide(unit.id)}
                      disabled={generatingUnitId === unit.id}
                      title="Generate & cache study notes for all topics in this unit"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-zinc-900 text-white hover:bg-black disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {generatingUnitId === unit.id ? (
                        <CircleNotch size={10} className="animate-spin" />
                      ) : (
                        <Sparkle size={10} weight="fill" />
                      )}
                      <span>{generatingUnitId === unit.id ? 'Generating...' : 'Gen Guide'}</span>
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {unitTopics.map((t, idx) => {
                    const tName = typeof t === 'string' ? t : t.topic_name;
                    const isSelected = activeTopic?.topic_name === tName;
                    const isDone = isTopicStudied(tName);

                    return (
                      <button
                        key={tName + idx}
                        type="button"
                        onClick={() => handleSelectTopic(tName)}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center gap-2.5 ${
                          isSelected
                            ? 'bg-zinc-900 text-white font-semibold shadow-2xs'
                            : 'text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900'
                        }`}
                      >
                        <span className="shrink-0">
                          {isDone ? (
                            <CheckCircle
                              size={14}
                              weight="fill"
                              className={isSelected ? 'text-emerald-400' : 'text-emerald-600'}
                            />
                          ) : (
                            <span
                              className={`inline-block w-3 h-3 rounded-full border-2 ${
                                isSelected ? 'border-white/70' : 'border-zinc-300'
                              }`}
                            />
                          )}
                        </span>
                        <span className="truncate flex-1">{tName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Right Content Reader */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white">
          {/* Mobile Topic Selector */}
          <div className="md:hidden border-b border-zinc-200/80 px-4 py-2.5 bg-white shrink-0">
            <select
              value={activeTopic?.topic_name || ''}
              onChange={(e) => handleSelectTopic(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-900 bg-zinc-50 outline-none"
            >
              {allTopics.map((t, i) => (
                <option key={t.topic_name + i} value={t.topic_name}>
                  {i + 1}. {t.topic_name}
                </option>
              ))}
            </select>
          </div>

          {/* Reader Sub-Nav Tabs */}
          <div className="border-b border-zinc-200/80 px-4 sm:px-6 py-2.5 bg-white shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'notes', label: 'Lesson Notes', icon: BookOpen },
                { id: 'formulas', label: `Formulas (${formulas.length})`, icon: TrendUp },
                { id: 'flashcards', label: `Flashcards (${flashcards.length})`, icon: Sparkle },
                { id: 'quiz', label: `Self-Check (${quizQuestions.length})`, icon: Lightning },
                { id: 'my-notes', label: 'My Notes', icon: FileText },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-zinc-900 text-white shadow-2xs'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                    }`}
                  >
                    <Icon size={13} weight={isActive ? 'bold' : 'regular'} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {onToggleTopicComplete && activeTopic && (
              <button
                type="button"
                onClick={() =>
                  onToggleTopicComplete(
                    course.subjectName,
                    activeTopic.topic_name,
                    !isCurrentTopicComplete
                  )
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  isCurrentTopicComplete
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                }`}
              >
                <CheckCircle size={13} weight={isCurrentTopicComplete ? 'fill' : 'regular'} />
                <span>{isCurrentTopicComplete ? 'Studied ✓' : 'Mark Studied'}</span>
              </button>
            )}
          </div>

          {/* Scrollable Chapter Body */}
          <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="max-w-3xl mx-auto space-y-6">
              {/* Chapter Title Header */}
              <div className="space-y-1.5 pb-4 border-b border-zinc-100">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400">
                    {activeTopic?.unitTitle || course.subjectName}
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                      content.source === 'static' || content.source === 'cached'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-zinc-100 text-zinc-600 border-zinc-200'
                    }`}
                  >
                    {content.source === 'cached'
                      ? 'Cached Syllabus Guide'
                      : content.source === 'static'
                      ? 'Curated Curriculum'
                      : 'Syllabus Outline'}
                  </span>
                </div>
                <h2 className="font-display font-bold text-xl sm:text-2xl text-zinc-900">
                  {activeTopic?.topic_name}
                </h2>
              </div>

              {unitGenError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <WarningCircle size={15} weight="fill" />
                  <span>{unitGenError}</span>
                </div>
              )}

              {/* Uncached Syllabus Prompt Banner (opt-in batch generation) */}
              {content.needsGeneration && activeTopic?.unitId && (
                <div className="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-zinc-600">
                    <span className="font-bold text-zinc-900 block">
                      Uploaded syllabus topic — study guide not cached yet
                    </span>
                    Generate full notes, formulas, flashcards, and MCQs for this entire unit in one
                    cached call.
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateUnitGuide(activeTopic.unitId)}
                    disabled={generatingUnitId === activeTopic.unitId}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {generatingUnitId === activeTopic.unitId ? (
                      <>
                        <CircleNotch size={13} className="animate-spin" />
                        <span>Generating Unit...</span>
                      </>
                    ) : (
                      <>
                        <Sparkle size={13} weight="fill" />
                        <span>Generate Unit Study Guide</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* TAB 1: LESSON NOTES */}
              {activeTab === 'notes' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-5 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                      Conceptual Overview
                    </h3>
                    <MarkdownRenderer content={content.overview} />
                  </div>

                  {content.key_points?.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                        Core Takeaways
                      </h3>
                      <div className="space-y-2">
                        {content.key_points.map((pt, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-3 p-3.5 rounded-xl border border-zinc-200/80 bg-white"
                          >
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-white text-[10px] font-bold shrink-0 mt-0.5">
                              {idx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                              <MarkdownRenderer content={pt} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {content.code_example?.code && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                        Reference Implementation
                      </h3>
                      <div className="rounded-2xl border border-zinc-200 overflow-hidden bg-zinc-950">
                        <div className="px-4 py-2 bg-zinc-900 border-b border-zinc-800 text-[10.5px] font-mono uppercase tracking-wider text-zinc-400">
                          {content.code_example.language || 'code'}
                        </div>
                        <pre className="p-4 text-xs font-mono text-zinc-100 overflow-x-auto leading-relaxed">
                          <code>{content.code_example.code}</code>
                        </pre>
                      </div>
                    </div>
                  )}

                  {content.exam_pitfalls?.length > 0 && (
                    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                        <Lightbulb size={15} weight="fill" className="text-amber-600" />
                        <span>Common Exam Pitfalls</span>
                      </div>
                      <ul className="space-y-1.5 text-xs text-amber-950">
                        {content.exam_pitfalls.map((pit, idx) => (
                          <li key={idx} className="leading-relaxed">
                            <MarkdownRenderer content={`• ${pit}`} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: FORMULAS & BOUNDS */}
              {activeTab === 'formulas' && (
                <div className="space-y-4">
                  {formulas.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-200 text-xs text-zinc-500">
                      No dedicated equations listed for this conceptual topic.
                    </div>
                  ) : (
                    formulas.map((f, idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl border border-zinc-200/90 bg-white p-5 space-y-2.5 shadow-2xs"
                      >
                        <h4 className="font-display font-bold text-sm text-zinc-900">{f.name}</h4>
                        <div className="rounded-xl bg-zinc-50 border border-zinc-200/70 px-4 py-3 overflow-x-auto text-center">
                          <MarkdownRenderer content={f.expression} />
                        </div>
                        {f.note && (
                          <div className="text-xs text-zinc-500">
                            <MarkdownRenderer content={f.note} />
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 3: INTERACTIVE FLASHCARDS (CLIENT-SIDE) */}
              {activeTab === 'flashcards' && (
                <div className="space-y-4">
                  {flashcards.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-200 text-xs text-zinc-500">
                      No flashcards available for this topic yet.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-xs text-zinc-500">
                        <span>
                          Card {cardIndex + 1} of {flashcards.length} (click card to flip)
                        </span>
                        <span className="font-semibold text-zinc-700">
                          {isFlipped ? 'Answer' : 'Prompt'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsFlipped((v) => !v)}
                        className={`w-full min-h-[210px] rounded-3xl border p-6 sm:p-8 flex flex-col items-center justify-center text-center transition-all cursor-pointer shadow-xs ${
                          isFlipped
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-zinc-50 text-zinc-900 border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${
                            isFlipped ? 'text-emerald-400' : 'text-zinc-400'
                          }`}
                        >
                          {isFlipped ? 'Back • Answer' : 'Front • Concept'}
                        </span>
                        <div className={isFlipped ? '[&_*]:!text-white' : ''}>
                          <MarkdownRenderer
                            content={
                              isFlipped
                                ? flashcards[cardIndex]?.back
                                : flashcards[cardIndex]?.front
                            }
                          />
                        </div>
                      </button>

                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => {
                            setCardIndex((i) => (i - 1 + flashcards.length) % flashcards.length);
                            setIsFlipped(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer"
                        >
                          <ArrowLeft size={13} />
                          <span>Previous</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsFlipped((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800 cursor-pointer"
                        >
                          <ArrowClockwise size={13} />
                          <span>Flip Card</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCardIndex((i) => (i + 1) % flashcards.length);
                            setIsFlipped(false);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer"
                        >
                          <span>Next</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: LOCAL SELF-CHECK QUIZ (0 API CALLS) */}
              {activeTab === 'quiz' && (
                <div className="space-y-4">
                  {quizQuestions.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-200 text-xs text-zinc-500">
                      No self-check questions available yet.
                    </div>
                  ) : (
                    <>
                      {quizQuestions.map((q, qIdx) => {
                        const chosen = selectedAnswers[qIdx];
                        return (
                          <div
                            key={qIdx}
                            className="rounded-2xl border border-zinc-200/90 bg-white p-5 space-y-3"
                          >
                            <div className="text-xs sm:text-sm font-bold text-zinc-900">
                              <MarkdownRenderer content={`${qIdx + 1}. ${q.question}`} />
                            </div>
                            <div className="space-y-2">
                              {(q.options || []).map((opt, optIdx) => {
                                const isPicked = chosen === optIdx;
                                const isCorrect = optIdx === q.correct_index;
                                let style =
                                  'border-zinc-200 bg-zinc-50/70 text-zinc-800 hover:border-zinc-400';
                                if (quizSubmitted) {
                                  if (isCorrect) {
                                    style = 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold';
                                  } else if (isPicked && !isCorrect) {
                                    style = 'border-rose-300 bg-rose-50 text-rose-900';
                                  }
                                } else if (isPicked) {
                                  style = 'border-zinc-900 bg-zinc-900 text-white font-semibold';
                                }

                                return (
                                  <button
                                    key={optIdx}
                                    type="button"
                                    disabled={quizSubmitted}
                                    onClick={() =>
                                      setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                                    }
                                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${style}`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {quizSubmitted && q.explanation && (
                              <div className="text-xs text-zinc-600 bg-zinc-50 border border-zinc-200/60 rounded-xl p-3">
                                <MarkdownRenderer content={`**Explanation:** ${q.explanation}`} />
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <div className="flex items-center justify-between pt-2">
                        {quizSubmitted ? (
                          <>
                            <span className="text-xs font-bold text-zinc-900">
                              Score: {quizScore} / {quizQuestions.length} (
                              {Math.round((quizScore / quizQuestions.length) * 100)}%)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAnswers({});
                                setQuizSubmitted(false);
                              }}
                              className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                            >
                              Retry Self-Check
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={Object.keys(selectedAnswers).length < quizQuestions.length}
                            onClick={handleSubmitSelfCheck}
                            className="ml-auto px-5 py-2.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                          >
                            Check Answers
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 5: PERSONAL STUDENT NOTES */}
              {activeTab === 'my-notes' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-zinc-500">
                      Personal study notes for <strong className="text-zinc-800">{activeTopic?.topic_name}</strong>
                    </span>
                    {notesSaved && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <Check size={13} weight="bold" />
                        Saved
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={10}
                    value={studentNotes}
                    onChange={(e) => setStudentNotes(e.target.value)}
                    placeholder="Write your own formulas, mnemonics, or exam reminders here..."
                    className="w-full rounded-2xl border border-zinc-200 p-4 text-xs sm:text-sm text-zinc-800 bg-zinc-50/50 focus:bg-white focus:border-zinc-900 outline-none leading-relaxed"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveNotes}
                      disabled={savingNotes}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingNotes ? (
                        <CircleNotch size={13} className="animate-spin" />
                      ) : (
                        <Check size={13} weight="bold" />
                      )}
                      <span>{savingNotes ? 'Saving...' : 'Save Notes'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Opt-In AI Tutor Slide-Over Drawer (Only invoked when student clicks Ask Tutor) */}
      {tutorDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-zinc-200 flex flex-col">
            <div className="px-5 py-3.5 border-b border-zinc-200/80 flex items-center justify-between bg-[#FAFAFA] shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-zinc-500">
                  <Sparkle size={12} weight="fill" className="text-zinc-800" />
                  <span>Opt-In AI Tutor</span>
                </div>
                <h3 className="font-display font-bold text-sm text-zinc-900 truncate">
                  {activeTopic?.topic_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTutorDrawerOpen(false)}
                className="h-8 w-8 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 cursor-pointer"
                aria-label="Close Tutor Drawer"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {tutorMessages.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <ChatCircleDots size={28} className="mx-auto text-zinc-300" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-zinc-800">
                      Need clarification on {activeTopic?.topic_name}?
                    </p>
                    <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                      Ask any follow-up question below. Your topic thread is saved and reused
                      automatically.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {[
                      `Give me a real-world analogy for ${activeTopic?.topic_name}`,
                      `Walk through an exam problem on ${activeTopic?.topic_name}`,
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() =>
                          onAskTutorInCourse?.(
                            course.subjectName,
                            activeTopic?.topic_name,
                            prompt,
                            { syllabusTopicId: activeTopic?.id || null }
                          )
                        }
                        className="text-[11px] px-3 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                tutorMessages.map((msg, i) => (
                  <div
                    key={msg.id || i}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-xs ${
                        msg.role === 'user'
                          ? 'bg-zinc-900 text-white'
                          : 'bg-zinc-50 border border-zinc-200/80 text-zinc-800'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <p>{msg.content}</p>
                      ) : (
                        <MarkdownRenderer content={msg.content} />
                      )}
                    </div>
                  </div>
                ))
              )}

              {isThinking && (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <CircleNotch size={14} className="animate-spin text-zinc-800" />
                  <span>AI Tutor thinking...</span>
                </div>
              )}
              <div ref={drawerBottomRef} />
            </div>

            <InputBar
              onSendMessage={(q) =>
                onAskTutorInCourse?.(course.subjectName, activeTopic?.topic_name, q, {
                  syllabusTopicId: activeTopic?.id || null,
                })
              }
              disabled={isThinking}
              placeholder={`Ask about ${activeTopic?.topic_name}...`}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default CourseView;
