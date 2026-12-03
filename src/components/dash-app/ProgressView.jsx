import { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../auth/AuthContext';
import journeyService from '../../services/journeyService';
import {
  ArrowClockwise,
  CalendarBlank,
  CircleNotch,
  Clock,
  Compass,
  Crown,
  GraduationCap,
  Lightning,
  Lock,
  ShieldWarning,
  Sparkle,
  WarningCircle,
  X,
} from '../icons';

const READINESS_BADGE = {
  Ready: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Nearly Ready': 'bg-sky-50 text-sky-700 border-sky-200',
  'Needs Preparation': 'bg-amber-50 text-amber-800 border-amber-200',
  'Not Started': 'bg-zinc-100 text-zinc-600 border-zinc-200',
};

const BAND_COLORS = {
  Mastered: 'bg-emerald-600',
  'Exam Ready': 'bg-emerald-500',
  Developing: 'bg-amber-500',
  Novice: 'bg-rose-500',
  'Studied (Unverified)': 'bg-sky-500',
  'Not Started': 'bg-zinc-300',
};

const KnowledgeRadarChart = ({ profile }) => {
  const axes = [
    { key: 'conceptual_k1_k2', label: 'Concept K1-K2' },
    { key: 'analytical_k3_k4', label: 'Analysis K3-K4' },
    { key: 'design_eval_k5_k6', label: 'Design K5-K6' },
    { key: 'code_trace_skill', label: 'Problem/Code' },
    { key: 'retention_stability', label: 'Retention' },
    { key: 'pyq_readiness', label: 'AKTU PYQ' },
  ];

  const cx = 110;
  const cy = 100;
  const maxR = 64;

  const polygonPoints = (radiusScale) =>
    axes
      .map((a, i) => {
        const angle = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
        const val = typeof radiusScale === 'function' ? radiusScale(a.key) : radiusScale;
        const r = maxR * (Math.max(5, Math.min(100, val)) / 100);
        return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <svg viewBox="0 0 220 200" className="w-52 h-48 shrink-0">
        {[25, 50, 75, 100].map((lvl) => (
          <polygon
            key={lvl}
            points={polygonPoints(lvl)}
            fill="none"
            stroke="#e4e4e7"
            strokeWidth="1"
          />
        ))}
        {axes.map((a, i) => {
          const angle = (Math.PI * 2 * i) / axes.length - Math.PI / 2;
          const x2 = cx + maxR * Math.cos(angle);
          const y2 = cy + maxR * Math.sin(angle);
          const lx = cx + (maxR + 18) * Math.cos(angle);
          const ly = cy + (maxR + 14) * Math.sin(angle);
          return (
            <g key={a.key}>
              <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#e4e4e7" strokeWidth="1" />
              <text
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-zinc-500 text-[8.5px] font-semibold"
              >
                {a.label}
              </text>
            </g>
          );
        })}
        <polygon
          points={polygonPoints((k) => Number(profile?.[k] || 0))}
          fill="rgba(24, 24, 27, 0.14)"
          stroke="#18181b"
          strokeWidth="2"
        />
      </svg>

      <div className="grid grid-cols-2 gap-2 flex-1 w-full">
        {axes.map((a) => {
          const val = Math.round(Number(profile?.[a.key] || 0));
          return (
            <div key={a.key} className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-200/70">
              <div className="flex items-center justify-between text-[11px] font-medium text-zinc-600">
                <span>{a.label}</span>
                <span className="font-mono font-bold text-zinc-900">{val}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-900 transition-all duration-500"
                  style={{ width: `${val}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ProgressView = ({
  onStartCheckpointAssessment,
  onStudyCheckpointTopic,
  refreshTrigger = 0,
}) => {
  const { user, userProfile } = useAuth();
  const [journey, setJourney] = useState(null);
  const [mistakes, setMistakes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Roadmap view preferences
  const [sequenceMode, setSequenceMode] = useState('personalized'); // 'personalized' | 'curriculum'
  const [semesterFilter, setSemesterFilter] = useState('active'); // 'active' | 'all' | number
  const [selectedCode, setSelectedCode] = useState(null);

  // Inline Exam Dates Modal State
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [examDatesDraft, setExamDatesDraft] = useState({});
  const [savingExams, setSavingExams] = useState(false);

  // Mistake Bank Drawer
  const [showMistakesPanel, setShowMistakesPanel] = useState(false);

  const loadJourney = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const roadmapData = await journeyService.getRoadmap();
      setJourney(roadmapData);
      setMistakes(roadmapData?.mistakes_list || []);
      setExamDatesDraft(roadmapData?.exam_dates || {});
      setSelectedCode((prev) =>
        prev || roadmapData?.checkpoints_personalized?.[0]?.course_code || null
      );
    } catch (err) {
      console.warn('[ProgressView] Failed to load learning journey:', err);
      setError('Could not load your Learning Journey. Ensure the backend service is running.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const roadmapData = await journeyService.getRoadmap();
        if (cancelled) return;
        setJourney(roadmapData);
        setMistakes(roadmapData?.mistakes_list || []);
        setExamDatesDraft(roadmapData?.exam_dates || {});
        setSelectedCode((prev) =>
          prev || roadmapData?.checkpoints_personalized?.[0]?.course_code || null
        );
        setError('');
      } catch (err) {
        if (!cancelled) {
          console.warn('[ProgressView] Failed to load learning journey:', err);
          setError('Could not load your Learning Journey. Ensure the backend service is running.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, userProfile?.semester, userProfile?.year_of_study, refreshTrigger]);

  const rawList = useMemo(() => {
    if (!journey) return [];
    return sequenceMode === 'curriculum'
      ? journey.checkpoints_curriculum_order || []
      : journey.checkpoints_personalized || [];
  }, [journey, sequenceMode]);

  const visibleCheckpoints = useMemo(() => {
    if (!journey) return [];
    const userSem = Number(journey.summary?.student_semester || userProfile?.semester || 3);
    if (semesterFilter === 'all') return rawList;
    if (semesterFilter === 'active') {
      return rawList.filter(
        (cp) =>
          cp.semester === userSem ||
          cp.verified_mastery_pct > 0 ||
          cp.syllabus_completion_pct > 0 ||
          cp.is_custom_syllabus ||
          (cp.recommendation?.rank || 99) <= 4
      );
    }
    return rawList.filter((cp) => cp.semester === Number(semesterFilter));
  }, [rawList, semesterFilter, journey, userProfile?.semester]);

  const selectedCheckpoint = useMemo(() => {
    return (
      rawList.find((c) => c.course_code === selectedCode) ||
      visibleCheckpoints[0] ||
      rawList[0] ||
      null
    );
  }, [rawList, visibleCheckpoints, selectedCode]);

  const handleSaveExamDates = async () => {
    try {
      setSavingExams(true);
      await journeyService.saveExamDates(examDatesDraft);
      setExamModalOpen(false);
      await loadJourney();
    } catch (err) {
      alert(err.message || 'Could not save exam dates.');
    } finally {
      setSavingExams(false);
    }
  };

  if (loading && !journey) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-zinc-500 text-xs gap-3 bg-white">
        <CircleNotch size={24} className="animate-spin text-zinc-900" />
        <span>Computing your adaptive AKTU Learning Journey &amp; SM-2 retention...</span>
      </div>
    );
  }

  if (error && !journey) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 bg-white">
        <WarningCircle size={28} className="text-rose-500" />
        <p className="text-sm font-medium text-zinc-700 max-w-md">{error}</p>
        <button
          type="button"
          onClick={loadJourney}
          className="px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const summary = journey?.summary || {};
  const knowledgeProfile = journey?.knowledge_profile || {};

  return (
    <div className="flex-1 overflow-y-auto bg-[#FAFAFA] px-4 py-6 sm:px-8 sm:py-8 text-left select-none">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Top Journey Banner */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1">
              <Compass size={13} weight="fill" className="text-zinc-900" />
              <span>AKTU NEP-2020 Adaptive Learning Roadmap</span>
              <span>•</span>
              <span>Sem {summary.student_semester || 3}</span>
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-zinc-900 tracking-tight">
              Your Learning Journey &amp; Mastery Checkpoints
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-1">
              Separates syllabus reading coverage from verified conceptual, problem-solving, and AKTU PYQ mastery.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setExamModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 cursor-pointer shadow-2xs"
            >
              <CalendarBlank size={14} weight="bold" />
              <span>
                {summary.nearest_exam_days !== null && summary.nearest_exam_days !== undefined
                  ? `Next Exam in ${summary.nearest_exam_days}d`
                  : 'Set Exam Dates'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowMistakesPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer shadow-2xs ${
                showMistakesPanel
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50'
              }`}
            >
              <ShieldWarning size={14} weight="fill" />
              <span>Mistake Bank ({summary.unresolved_mistakes ?? mistakes.length})</span>
            </button>

            <button
              type="button"
              onClick={loadJourney}
              title="Refresh Journey"
              className="p-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 cursor-pointer"
            >
              <ArrowClockwise size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* 4 Journey Pulse Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-zinc-900 text-white p-4 space-y-1 shadow-xs">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
              Semester Readiness
            </span>
            <div className="font-display font-bold text-2xl">
              {Math.round(summary.overall_readiness_pct || 0)}%
            </div>
            <div className="text-[11px] text-zinc-300">
              Weighted across active Sem {summary.student_semester} checkpoints
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-zinc-200/90 p-4 space-y-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
              SM-2 Revisions Due
            </span>
            <div className="font-display font-bold text-2xl text-amber-600">
              {summary.revisions_due_today ?? 0}
            </div>
            <div className="text-[11px] text-zinc-500">
              Topics with forgetting decay &lt; 72%
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-zinc-200/90 p-4 space-y-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
              Recommended Next
            </span>
            <div className="font-display font-bold text-xl text-zinc-900 truncate">
              {summary.recommended_next_code || 'BCS301'}
            </div>
            <div className="text-[11px] text-zinc-500">
              Prioritized by Hybrid XGBoost + DAG
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-zinc-200/90 p-4 space-y-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
              Mistake Recovery Queue
            </span>
            <div className="font-display font-bold text-2xl text-rose-600">
              {summary.unresolved_mistakes ?? mistakes.length}
            </div>
            <div className="text-[11px] text-zinc-500">
              Graduate by solving twice accurately
            </div>
          </div>
        </div>

        {/* Optional Active Mistake Bank Drawer */}
        {showMistakesPanel && (
          <div className="rounded-3xl border border-rose-200 bg-white p-5 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldWarning size={18} weight="fill" className="text-rose-600" />
                <h2 className="font-display font-bold text-base text-zinc-900">
                  Automatic Mistake Bank &amp; Misconception Tracker
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowMistakesPanel(false)}
                className="text-zinc-400 hover:text-zinc-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            {mistakes.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No unresolved mistakes logged yet! Incorrect answers from quizzes and AKTU PYQs are captured automatically for targeted recovery drills.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {mistakes.slice(0, 6).map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-2xl border border-rose-100 bg-rose-50/40 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-mono font-bold text-rose-800">
                        {m.course_code || m.subject} • {m.bloom_level || 'K2'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-rose-200 text-rose-700 font-semibold capitalize">
                        {(m.error_category || 'conceptual').replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-zinc-900 line-clamp-2">{m.question_text}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10.5px] text-zinc-500">
                        Retries passed: {m.retry_success_count || 0}/2
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onStartCheckpointAssessment?.({
                            courseCode: m.course_code || m.subject,
                            subject: m.subject,
                            mode: 'weak_area',
                            topicName: m.topic_name,
                            autoStart: true,
                          })
                        }
                        className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
                      >
                        Fix in Drill →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Dynamic Student 6-Axis Knowledge Profile */}
        <div className="rounded-3xl border border-zinc-200/90 bg-white p-5 space-y-3 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-base text-zinc-900">
                Dynamic Student Knowledge Profile
              </h2>
              <p className="text-xs text-zinc-500">
                Live Bloom-stratified competency radar updated automatically after every assessment.
              </p>
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 self-start">
              Streak: {summary.streak_days || 0} day(s)
            </span>
          </div>
          <KnowledgeRadarChart profile={knowledgeProfile} />
        </div>

        {/* Roadmap Controls: Sequence & Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 gap-1">
            {[
              { id: 'personalized', label: 'Personalized Order (AI Recommended)' },
              { id: 'curriculum', label: 'AKTU Sem I–VIII Sequence' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSequenceMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  sequenceMode === tab.id
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { id: 'active', label: `Active (Sem ${summary.student_semester || 3} & Recommended)` },
              { id: 'all', label: 'All Years (1–4)' },
              { id: 1, label: 'Sem 1' },
              { id: 3, label: 'Sem 3' },
              { id: 4, label: 'Sem 4' },
              { id: 5, label: 'Sem 5' },
              { id: 6, label: 'Sem 6' },
              { id: 7, label: 'Sem 7' },
            ].map((pill) => (
              <button
                key={String(pill.id)}
                type="button"
                onClick={() => setSemesterFilter(pill.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  semesterFilter === pill.id
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-300'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* Split Interactive Roadmap Track + Checkpoint Assessment Hub */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Interactive Subject Checkpoint Track */}
          <div className="lg:col-span-5 space-y-3 relative">
            {visibleCheckpoints.map((cp, index) => {
              const isSelected = selectedCheckpoint?.course_code === cp.course_code;
              const rec = cp.recommendation || {};
              const isBlocked = rec.eligibility === 'blocked';
              const isRecommendedTop = sequenceMode === 'personalized' && index === 0;

              return (
                <button
                  key={cp.course_code}
                  type="button"
                  onClick={() => setSelectedCode(cp.course_code)}
                  className={`w-full text-left rounded-3xl border p-4 transition-all cursor-pointer relative ${
                    isSelected
                      ? 'border-zinc-900 bg-white ring-2 ring-zinc-900/10 shadow-md'
                      : 'border-zinc-200/90 bg-white hover:border-zinc-300 shadow-2xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`h-8 w-8 rounded-xl flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                          cp.readiness?.status === 'Ready'
                            ? 'bg-emerald-600 text-white'
                            : isRecommendedTop
                            ? 'bg-zinc-900 text-white'
                            : 'bg-zinc-100 text-zinc-800'
                        }`}
                      >
                        {isBlocked ? <Lock size={14} weight="bold" /> : `#${rec.rank || index + 1}`}
                      </span>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10.5px] font-mono font-bold text-zinc-500">
                            {cp.course_code} • Sem {cp.semester}
                          </span>
                          {isRecommendedTop && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-zinc-900 text-white">
                              Recommended Next
                            </span>
                          )}
                          {cp.is_custom_syllabus && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                              Custom PDF
                            </span>
                          )}
                        </div>
                        <h3 className="font-display font-bold text-sm text-zinc-900 truncate mt-0.5">
                          {cp.name}
                        </h3>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                        READINESS_BADGE[cp.readiness?.status] || READINESS_BADGE['Not Started']
                      }`}
                    >
                      {cp.readiness?.status}
                    </span>
                  </div>

                  {/* Dual Metric: Syllabus Completion vs Verified Effective Mastery */}
                  <div className="mt-3 grid grid-cols-2 gap-2.5 text-[11px]">
                    <div className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>Syllabus Cover</span>
                        <span className="font-mono font-bold text-zinc-800">
                          {Math.round(cp.syllabus_completion_pct)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-sky-500"
                          style={{ width: `${cp.syllabus_completion_pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-zinc-500">
                        <span>Verified Mastery</span>
                        <span className="font-mono font-bold text-zinc-900">
                          {Math.round(cp.effective_mastery_pct)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            BAND_COLORS[cp.mastery_band] || 'bg-zinc-900'
                          }`}
                          style={{ width: `${cp.effective_mastery_pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Compact Checkpoint Pills */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 font-medium">
                      Band: {cp.mastery_band}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 font-medium">
                      Quiz: {Math.round(cp.quiz_performance?.avg_pct || 0)}%
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 font-medium">
                      PYQ: {Math.round(cp.pyq_performance?.avg_pct || 0)}%
                    </span>
                    {cp.revision_due_count > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                        {cp.revision_due_count} Due Review
                      </span>
                    )}
                    {rec.days_to_exam !== null && rec.days_to_exam !== undefined && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                        Exam: {rec.days_to_exam}d
                      </span>
                    )}
                  </div>

                  {rec.why_prioritized?.[0] && (
                    <p className="mt-2.5 text-[11px] text-zinc-500 line-clamp-1">
                      Why: {rec.why_prioritized[0]}
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* RIGHT COLUMN: Intelligent Checkpoint Assessment Hub */}
          <div className="lg:col-span-7">
            {selectedCheckpoint ? (
              <div className="rounded-3xl border border-zinc-200/90 bg-white p-5 sm:p-6 shadow-xs space-y-6">
                {/* Hub Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-md bg-zinc-900 text-white font-mono text-xs font-bold">
                        {selectedCheckpoint.course_code}
                      </span>
                      <span className="text-xs font-semibold text-zinc-500">
                        Sem {selectedCheckpoint.semester} • {selectedCheckpoint.credits} Credits • {selectedCheckpoint.category}
                      </span>
                    </div>
                    <h2 className="font-display font-bold text-xl text-zinc-900">
                      {selectedCheckpoint.name}
                    </h2>
                    <div className="flex items-center gap-3 text-xs text-zinc-500 pt-0.5 flex-wrap">
                      <span>
                        Projected AKTU Score:{' '}
                        <strong className="text-zinc-900 font-mono">
                          {selectedCheckpoint.exam_projection?.projected_total_100}/100
                        </strong>{' '}
                        (TE {selectedCheckpoint.exam_projection?.projected_te_70}/70 + Internal{' '}
                        {selectedCheckpoint.exam_projection?.projected_internal_30}/30)
                      </span>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full border text-xs font-bold shrink-0 ${
                      READINESS_BADGE[selectedCheckpoint.readiness?.status] ||
                      READINESS_BADGE['Not Started']
                    }`}
                  >
                    Readiness: {selectedCheckpoint.readiness?.status} (
                    {Math.round(selectedCheckpoint.readiness?.score || 0)}%)
                  </span>
                </div>

                {/* Actionable Diagnostic Feedback Banners */}
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Intelligent Diagnostic Feedback
                  </div>
                  {(selectedCheckpoint.actionable_feedback || []).map((fb, idx) => (
                    <div
                      key={idx}
                      className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 ${
                        fb.severity === 'success'
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          : fb.severity === 'warning'
                          ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-800'
                      }`}
                    >
                      <div className="space-y-0.5 text-xs">
                        <div className="font-bold">{fb.title}</div>
                        <p className="leading-relaxed opacity-90">{fb.message}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onStartCheckpointAssessment?.({
                            courseCode: selectedCheckpoint.course_code,
                            subject: selectedCheckpoint.curated_subject_name,
                            mode: fb.action_mode || 'topic',
                            autoStart: true,
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 text-white text-[11px] font-semibold shrink-0 cursor-pointer hover:bg-black"
                      >
                        Act Now
                      </button>
                    </div>
                  ))}
                </div>

                {/* Prerequisite Gap & Cross-Course Bridge Warnings */}
                {(selectedCheckpoint.prerequisites_status?.missing?.length > 0 ||
                  selectedCheckpoint.prerequisites_status?.unit_bridges?.length > 0) && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-2">
                    <div className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                      <ShieldWarning size={15} weight="fill" className="text-rose-600" />
                      <span>Prerequisite Knowledge Gaps Detected</span>
                    </div>
                    {selectedCheckpoint.prerequisites_status.missing.map((mp) => (
                      <div
                        key={mp.course_code}
                        className="flex items-center justify-between text-xs text-rose-900 bg-white/80 rounded-xl px-3 py-2 border border-rose-100"
                      >
                        <span>
                          <strong>{mp.course_code}</strong> ({mp.name}) mastery is {mp.mastery}% (&lt; 65% target)
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedCode(mp.course_code)}
                          className="font-bold text-rose-700 hover:underline cursor-pointer"
                        >
                          Open Checkpoint →
                        </button>
                      </div>
                    ))}
                    {selectedCheckpoint.prerequisites_status.unit_bridges.map((br, i) => (
                      <div key={i} className="text-xs text-rose-800 px-1">
                        • {br.note} (Current {br.source_code} Unit {br.source_unit}: {br.source_mastery}%)
                      </div>
                    ))}
                  </div>
                )}

                {/* Explainable Priority Breakdown ("Why Recommended Here?") */}
                {selectedCheckpoint.recommendation?.factor_breakdown && (
                  <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                        Why #{selectedCheckpoint.recommendation.rank} in Your Personalized Path
                      </span>
                      <span className="text-[11px] font-mono font-bold text-zinc-700">
                        Priority Score: {selectedCheckpoint.recommendation.priority_score}
                      </span>
                    </div>
                    <ul className="space-y-1">
                      {(selectedCheckpoint.recommendation.why_prioritized || []).map((w, i) => (
                        <li key={i} className="text-xs text-zinc-700 flex items-center gap-1.5">
                          <Sparkle size={12} weight="fill" className="text-zinc-900 shrink-0" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {Object.entries(selectedCheckpoint.recommendation.factor_breakdown).map(
                        ([label, pct]) => (
                          <span
                            key={label}
                            className="text-[10.5px] font-medium px-2 py-0.5 rounded-md bg-white border border-zinc-200 text-zinc-700"
                          >
                            {label}: <strong className="font-mono">{pct}%</strong>
                          </span>
                        )
                      )}
                    </div>
                  </div>
                )}

                {/* Strong vs Weak vs Revision Topics Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase text-emerald-800">
                      Strong Topics
                    </div>
                    {selectedCheckpoint.strong_topics?.length ? (
                      selectedCheckpoint.strong_topics.map((t) => (
                        <div key={t} className="text-[11.5px] text-emerald-950 font-medium truncate">
                          • {t}
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-zinc-500">Pass quizzes (&ge;75%) to unlock</div>
                    )}
                  </div>

                  <div className="p-3 rounded-2xl border border-rose-200/70 bg-rose-50/40 space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase text-rose-800">
                      Weak Areas
                    </div>
                    {selectedCheckpoint.weak_topics?.length ? (
                      selectedCheckpoint.weak_topics.map((t) => (
                        <div key={t} className="text-[11.5px] text-rose-950 font-medium truncate">
                          • {t}
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-zinc-500">No weak areas flagged yet</div>
                    )}
                  </div>

                  <div className="p-3 rounded-2xl border border-amber-200/70 bg-amber-50/40 space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase text-amber-800">
                      Topics Due Revision
                    </div>
                    {selectedCheckpoint.topics_requiring_revision?.length ? (
                      selectedCheckpoint.topics_requiring_revision.map((t) => (
                        <div
                          key={t.topic_name}
                          className="text-[11.5px] text-amber-950 font-medium truncate"
                        >
                          • {t.topic_name} ({t.retention_pct}%)
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-zinc-500">All studied topics fresh</div>
                    )}
                  </div>
                </div>

                {/* 5 Intelligent Checkpoint Assessment Hub Actions */}
                <div className="space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Checkpoint Assessment Hub
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[
                      { mode: 'topic', label: 'Topic Quiz', sub: 'Focused check', icon: Lightning },
                      {
                        mode: 'pyq',
                        label: 'AKTU PYQs',
                        sub: `${selectedCheckpoint.pyq_performance?.available_pyqs || 0} Past Qs`,
                        icon: GraduationCap,
                      },
                      {
                        mode: 'weak_area',
                        label: 'Weak Drills',
                        sub: 'Fix mistakes',
                        icon: ShieldWarning,
                      },
                      {
                        mode: 'revision',
                        label: 'Spaced Review',
                        sub: `${selectedCheckpoint.revision_due_count || 0} Due`,
                        icon: Clock,
                      },
                      {
                        mode: 'gate',
                        label: 'Subject Gate',
                        sub: 'All 5 Units',
                        icon: Crown,
                      },
                    ].map((act) => {
                      const Icon = act.icon;
                      return (
                        <button
                          key={act.mode}
                          type="button"
                          onClick={() =>
                            onStartCheckpointAssessment?.({
                              courseCode: selectedCheckpoint.course_code,
                              subject: selectedCheckpoint.curated_subject_name,
                              mode: act.mode,
                              autoStart: true,
                            })
                          }
                          className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                            act.mode === 'gate'
                              ? 'bg-zinc-900 border-zinc-900 text-white hover:bg-black'
                              : 'bg-zinc-50/80 border-zinc-200 hover:border-zinc-900 text-zinc-900'
                          }`}
                        >
                          <Icon size={16} weight="fill" />
                          <div>
                            <div className="text-xs font-bold leading-tight">{act.label}</div>
                            <div
                              className={`text-[10px] mt-0.5 ${
                                act.mode === 'gate' ? 'text-zinc-300' : 'text-zinc-500'
                              }`}
                            >
                              {act.sub}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Unit-Level Milestones (AKTU Units I-V) */}
                <div className="space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Unit &amp; Topic Milestones (AKTU CO &amp; Bloom Mapped)
                  </div>
                  <div className="space-y-2.5">
                    {(selectedCheckpoint.units || []).map((unit) => (
                      <div
                        key={unit.unit_number}
                        className="rounded-2xl border border-zinc-200/80 bg-zinc-50/40 p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200 font-mono text-[10.5px] font-bold text-zinc-800">
                              Unit {unit.unit_number}
                            </span>
                            <span className="font-semibold text-xs sm:text-sm text-zinc-900 truncate">
                              {unit.title}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-500">
                              {(unit.co_tags || []).join(',')} • {(unit.bloom_levels || []).join(',')}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono font-bold text-zinc-700">
                              Mastery {Math.round(unit.effective_mastery_pct)}%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onStartCheckpointAssessment?.({
                                  courseCode: selectedCheckpoint.course_code,
                                  subject: selectedCheckpoint.curated_subject_name,
                                  mode: 'topic',
                                  unitNumber: unit.unit_number,
                                  topicName: unit.title,
                                  autoStart: true,
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-zinc-900 text-white text-[10.5px] font-semibold hover:bg-black cursor-pointer"
                            >
                              Assess Unit
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {(unit.topics || []).map((t) => (
                            <div
                              key={t.topic_name}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-zinc-200/70 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span
                                  className={`h-2 w-2 rounded-full shrink-0 ${
                                    t.needs_revision
                                      ? 'bg-amber-500'
                                      : t.effective_mastery >= 75
                                      ? 'bg-emerald-500'
                                      : t.verified_mastery > 0
                                      ? 'bg-sky-500'
                                      : t.syllabus_completed
                                      ? 'bg-indigo-400'
                                      : 'bg-zinc-300'
                                  }`}
                                />
                                <span className="font-medium text-zinc-800 truncate">
                                  {t.topic_name}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 shrink-0">
                                  {t.status}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono text-[11px] font-semibold text-zinc-600">
                                  {t.verified_mastery > 0
                                    ? `${Math.round(t.effective_mastery)}% (R:${Math.round(t.retention_pct)}%)`
                                    : t.syllabus_completed
                                    ? 'Read Only'
                                    : '0%'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onStudyCheckpointTopic?.(
                                      selectedCheckpoint.curated_subject_name,
                                      t.topic_name,
                                      selectedCheckpoint.course_code
                                    )
                                  }
                                  className="px-2 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-[10.5px] font-semibold text-zinc-700 cursor-pointer"
                                >
                                  Study
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onStartCheckpointAssessment?.({
                                      courseCode: selectedCheckpoint.course_code,
                                      subject: selectedCheckpoint.curated_subject_name,
                                      mode: t.needs_revision ? 'revision' : 'topic',
                                      unitNumber: unit.unit_number,
                                      topicName: t.topic_name,
                                      autoStart: true,
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-[10.5px] font-semibold text-zinc-900 cursor-pointer"
                                >
                                  Quiz
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Exam Dates Configuration Modal */}
      {examModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-zinc-900">
                Set Upcoming Exam Dates
              </h3>
              <button
                type="button"
                onClick={() => setExamModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-800 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              Setting exam dates automatically prioritizes urgent subjects in your Learning Journey and switches your Daily Plan into Exam Sprint Mode inside 14 days.
            </p>
            <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
              {rawList.slice(0, 12).map((cp) => (
                <div key={cp.course_code} className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono font-bold text-zinc-900">{cp.course_code}</div>
                    <div className="text-[11px] text-zinc-500 truncate">{cp.name}</div>
                  </div>
                  <input
                    type="date"
                    value={examDatesDraft[cp.course_code] || ''}
                    onChange={(e) =>
                      setExamDatesDraft((prev) => ({
                        ...prev,
                        [cp.course_code]: e.target.value,
                      }))
                    }
                    className="rounded-xl border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-900"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExamModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveExamDates}
                disabled={savingExams}
                className="px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer disabled:opacity-50"
              >
                {savingExams ? 'Saving...' : 'Save Dates & Re-rank'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProgressView;
