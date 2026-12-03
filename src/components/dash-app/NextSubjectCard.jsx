import { useState, useEffect, useMemo } from 'react';
import csCurriculum from '../../data/csSubjects.json';
import { chatbotService } from '../../services/chatbotService';
import {
  ArrowRight,
  Brain,
  Check,
  CheckCircle,
  CircleNotch,
  Compass,
  Play,
  Sparkle,
} from '../icons';

const ALL_CURRICULUM_SUBJECTS = csCurriculum.flatMap((yr) =>
  yr.subjects.map((s) => ({ ...s, year: yr.year }))
);

export const NextSubjectCard = ({ userProfile, onStartTopic, onOpenSubjects }) => {
  const [prediction, setPrediction] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  // Interactive "Mark Already Studied" simulator panel for testing / mid-degree students
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [selectedStudiedIds, setSelectedStudiedIds] = useState([]);
  const [lastStudiedId, setLastStudiedId] = useState('');
  const [simulating, setSimulating] = useState(false);

  const subjectLookup = useMemo(() => {
    const map = {};
    ALL_CURRICULUM_SUBJECTS.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadPrediction = async () => {
      try {
        setLoading(true);
        setUnavailable(false);
        const data = await chatbotService.getNextSubjectRecommendation();
        if (!cancelled) {
          setPrediction(data);
        }
      } catch (err) {
        console.warn('[NextSubjectCard] ML service unavailable:', err.message);
        if (!cancelled) {
          setUnavailable(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPrediction();
    return () => {
      cancelled = true;
    };
  }, [userProfile?.id]);

  const toggleStudiedSubject = (subjectId) => {
    setSelectedStudiedIds((prev) => {
      const exists = prev.includes(subjectId);
      const next = exists ? prev.filter((id) => id !== subjectId) : [...prev, subjectId];
      if (!exists) {
        setLastStudiedId(subjectId);
      } else if (lastStudiedId === subjectId) {
        setLastStudiedId(next[next.length - 1] || '');
      }
      return next;
    });
  };

  const handleRunSimulation = async () => {
    try {
      setSimulating(true);
      setUnavailable(false);
      const primaryGoal = Array.isArray(userProfile?.primary_goals) && userProfile.primary_goals.length > 0
        ? userProfile.primary_goals[0]
        : 'University Examinations';
      const data = await chatbotService.getNextSubjectRecommendation({
        studied_subjects: selectedStudiedIds,
        last_subject: lastStudiedId || null,
        year_of_study: userProfile?.year_of_study || 1,
        semester: userProfile?.semester || 1,
        programming_proficiency: userProfile?.programming_proficiency || 'Beginner',
        primary_goal: primaryGoal,
      });
      setPrediction(data);
    } catch (err) {
      console.warn('[NextSubjectCard] Simulation failed:', err.message);
      setUnavailable(true);
    } finally {
      setSimulating(false);
    }
  };

  const handleResetToLive = async () => {
    setSelectedStudiedIds([]);
    setLastStudiedId('');
    setSimulatorOpen(false);
    try {
      setSimulating(true);
      const data = await chatbotService.getNextSubjectRecommendation();
      setPrediction(data);
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    } finally {
      setSimulating(false);
    }
  };

  const handleLaunchSubject = (rec) => {
    const meta = subjectLookup[rec.subject_id];
    if (meta && meta.topics?.length > 0) {
      onStartTopic?.(meta.name, meta.topics[0], {
        subjectTopics: meta.topics,
      });
    } else {
      onOpenSubjects?.(rec.subject_name);
    }
  };

  const topRec = prediction?.recommended_subject || null;
  const alternatives = (prediction?.recommendations || []).slice(1, 3);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain size={16} weight="bold" className="text-zinc-800" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
            ML Next Subject Predictor
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setSimulatorOpen((v) => !v)}
          className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 transition-colors cursor-pointer"
        >
          {simulatorOpen ? 'Close Subject Selector' : 'Customize Studied Subjects'}
        </button>
      </div>

      {simulatorOpen && (
        <div className="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-600 font-medium">
              Select subjects you have already completed to predict what to study next:
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetToLive}
                className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 cursor-pointer"
              >
                Reset to Profile
              </button>
              <button
                type="button"
                onClick={handleRunSimulation}
                disabled={simulating}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-zinc-900 hover:bg-black text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {simulating && <CircleNotch size={12} className="animate-spin" />}
                <span>Predict Next</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {ALL_CURRICULUM_SUBJECTS.map((subj) => {
              const checked = selectedStudiedIds.includes(subj.id);
              return (
                <label
                  key={subj.id}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-zinc-900/20 ${
                    checked
                      ? 'border-zinc-900 bg-white text-zinc-900 font-semibold'
                      : 'border-zinc-200/80 bg-white/70 text-zinc-600 hover:border-zinc-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStudiedSubject(subj.id)}
                    className="sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border shrink-0 ${
                      checked ? 'bg-zinc-900 border-zinc-900 text-white' : 'border-zinc-300 bg-white'
                    }`}
                  >
                    {checked && <Check size={10} weight="bold" />}
                  </span>
                  <span className="truncate">{subj.name}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/50 p-5 flex items-center gap-2.5 text-xs text-zinc-500">
          <CircleNotch size={16} className="animate-spin text-zinc-700" />
          <span>Running prerequisite &amp; learning-flow ML predictor...</span>
        </div>
      ) : unavailable ? (
        <div className="rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-500">
          <span>
            Start <code className="font-mono text-zinc-700">chatbot-service</code> to enable live XGBoost next-subject predictions.
          </span>
          <button
            type="button"
            onClick={() => onOpenSubjects?.()}
            className="text-xs font-semibold text-zinc-800 hover:text-black inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <span>Browse Curriculum</span>
            <ArrowRight size={12} weight="bold" />
          </button>
        </div>
      ) : topRec ? (
        <article className="rounded-3xl border border-zinc-200/90 bg-gradient-to-br from-white to-zinc-50/80 p-5 sm:p-6 shadow-xs space-y-4">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Sparkle size={11} weight="fill" />
                  <span>Recommended Next</span>
                </span>
                {topRec.course_code && (
                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-zinc-900 text-white">
                    {topRec.course_code}
                  </span>
                )}
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                  Year {topRec.year} • Sem {topRec.semester_recommended}
                </span>
                <span className="text-[11px] font-mono font-semibold text-zinc-700">
                  {topRec.confidence}% priority
                </span>
                {topRec.days_to_exam !== null && topRec.days_to_exam !== undefined && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    Exam in {topRec.days_to_exam}d
                  </span>
                )}
              </div>
              <h3 className="font-display font-bold text-lg sm:text-xl text-zinc-900">
                {topRec.subject_name}
              </h3>
              {topRec.recommended_topic && (
                <p className="text-xs text-zinc-500">
                  Priority topic: <strong className="text-zinc-800">{topRec.recommended_topic.topic_name}</strong> ({topRec.recommended_topic.reason})
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleLaunchSubject(topRec)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              <Play size={13} weight="fill" />
              <span>Start Subject</span>
              <ArrowRight size={13} weight="bold" />
            </button>
          </header>

          <div className="space-y-2">
            <ul className="space-y-1">
              {topRec.reasons.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-zinc-600">
                  <CheckCircle size={14} weight="fill" className="text-emerald-600 shrink-0 mt-0.5" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
            {topRec.factor_breakdown && Object.keys(topRec.factor_breakdown).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {Object.entries(topRec.factor_breakdown).map(([factor, pct]) => (
                  <span
                    key={factor}
                    className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white border border-zinc-200 text-zinc-600"
                  >
                    {factor}: <strong className="font-mono text-zinc-900">{pct}%</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {alternatives.length > 0 && (
            <footer className="pt-3 border-t border-zinc-200/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
                <Compass size={13} weight="bold" />
                <span>Alternative next paths:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {alternatives.map((alt) => (
                  <button
                    key={alt.subject_id}
                    type="button"
                    onClick={() => handleLaunchSubject(alt)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:border-zinc-400 text-xs font-medium text-zinc-700 hover:text-zinc-900 transition-colors cursor-pointer"
                  >
                    <span>{alt.subject_name}</span>
                    <span className="font-mono text-[10.5px] text-zinc-400">{alt.confidence}%</span>
                  </button>
                ))}
              </div>
            </footer>
          )}
        </article>
      ) : (
        <article className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle size={20} weight="fill" className="text-emerald-600 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-zinc-900">All 15 Core CS Subjects Completed</h3>
              <p className="text-xs text-zinc-600">
                Upload a custom elective syllabus or review any topic from Subjects.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenSubjects?.()}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            Open Subjects
          </button>
        </article>
      )}
    </section>
  );
};

export default NextSubjectCard;
