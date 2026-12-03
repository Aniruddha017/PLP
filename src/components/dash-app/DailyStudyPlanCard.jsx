import { useState, useEffect } from 'react';
import journeyService from '../../services/journeyService';
import {
  ArrowClockwise,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle,
  CircleNotch,
  Clock,
  Lightning,
  Play,
  Sparkle,
} from '../icons';

const MODE_META = {
  balanced: {
    label: 'Balanced Growth',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  revision_catchup: {
    label: 'Revision Catch-Up',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  exam_sprint: {
    label: 'Exam Sprint Mode',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export const DailyStudyPlanCard = ({
  userProfile,
  onLaunchLearnTask,
  onLaunchQuizTask,
  refreshKey = 0,
}) => {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyTaskId, setBusyTaskId] = useState(null);
  const [addingBonus, setAddingBonus] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const loadPlan = async (regenerate = false) => {
    try {
      if (regenerate) setRegenerating(true);
      else setLoading(true);
      setUnavailable(false);
      const data = await journeyService.getTodayDailyPlan(regenerate);
      setPlan(data);
    } catch (err) {
      console.warn('[DailyStudyPlanCard] Could not load daily plan:', err.message);
      setUnavailable(true);
    } finally {
      setLoading(false);
      setRegenerating(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await journeyService.getTodayDailyPlan(false);
        if (!cancelled) {
          setPlan(data);
          setUnavailable(false);
        }
      } catch (err) {
        console.warn('[DailyStudyPlanCard] Could not load daily plan:', err.message);
        if (!cancelled) setUnavailable(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userProfile?.id, refreshKey]);

  const handleToggleTask = async (task) => {
    const nextState = !task.completed;
    setBusyTaskId(task.id);
    // Optimistic update
    setPlan((prev) => {
      if (!prev) return prev;
      const tasks = (prev.tasks || []).map((t) =>
        t.id === task.id ? { ...t, completed: nextState } : t
      );
      const completed_minutes = tasks.reduce(
        (sum, t) => sum + (t.completed ? Number(t.duration_minutes || 0) : 0),
        0
      );
      return {
        ...prev,
        tasks,
        completed_minutes,
        is_completed: tasks.length > 0 && tasks.every((t) => t.completed),
      };
    });

    try {
      const updated = await journeyService.toggleDailyTask(task.id, nextState);
      if (updated && updated.tasks) {
        setPlan(updated);
      }
    } catch (err) {
      console.warn('[DailyStudyPlanCard] Task toggle warning:', err.message);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleBonusTask = async () => {
    try {
      setAddingBonus(true);
      const updated = await journeyService.addDailyBonusTask();
      if (updated && updated.tasks) {
        setPlan(updated);
      }
    } catch (err) {
      console.warn('[DailyStudyPlanCard] Bonus task error:', err.message);
    } finally {
      setAddingBonus(false);
    }
  };

  if (unavailable && !plan) {
    return null;
  }

  const modeMeta = MODE_META[plan?.mode] || MODE_META.balanced;
  const tasks = plan?.tasks || [];
  const completedCount = tasks.filter((t) => t.completed).length;
  const budget = Math.max(1, Number(plan?.budget_minutes || 90));
  const doneMins = Number(plan?.completed_minutes || 0);
  const progressPct = Math.min(100, Math.round((doneMins / budget) * 100));

  return (
    <section className="rounded-3xl border border-zinc-200/90 bg-white p-5 sm:p-6 shadow-xs space-y-4 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-zinc-900 text-white">
              <Sparkle size={11} weight="fill" />
              <span>What Should I Study Today?</span>
            </span>
            {plan && (
              <span
                className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border ${modeMeta.badgeClass}`}
              >
                {modeMeta.label}
              </span>
            )}
            {plan?.reconciled_from && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                <CalendarCheck size={11} />
                <span>Rebalanced from {plan.reconciled_from}</span>
              </span>
            )}
          </div>
          <h2 className="font-display font-bold text-lg text-zinc-900 tracking-tight">
            Personalized Daily Learning Queue
          </h2>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <div className="text-xs font-mono font-bold text-zinc-900">
              {doneMins} / {budget} min
            </div>
            <div className="text-[10.5px] text-zinc-500">
              {completedCount}/{tasks.length} tasks done
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadPlan(true)}
            disabled={regenerating || loading}
            title="Refresh today's plan"
            className="p-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 cursor-pointer disabled:opacity-50"
          >
            <ArrowClockwise size={14} className={regenerating ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Budget progress bar */}
      <div className="w-full h-1.5 rounded-full bg-zinc-100 overflow-hidden">
        <div
          className="h-full rounded-full bg-zinc-900 transition-all duration-500"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-500">
          <CircleNotch size={16} className="animate-spin text-zinc-800" />
          <span>Synthesizing today&apos;s adaptive plan...</span>
        </div>
      ) : (
        <>
          {/* Learning Objectives */}
          {Array.isArray(plan?.learning_objectives) && plan.learning_objectives.length > 0 && (
            <div className="rounded-2xl bg-zinc-50/90 border border-zinc-200/70 px-3.5 py-2.5 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Today&apos;s Objectives
              </div>
              <ul className="space-y-0.5">
                {plan.learning_objectives.map((obj, idx) => (
                  <li key={idx} className="text-xs text-zinc-700 flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-900 shrink-0" />
                    <span>{obj}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Task Cards */}
          <div className="space-y-2.5">
            {tasks.map((task) => {
              const isDone = Boolean(task.completed);
              return (
                <div
                  key={task.id}
                  className={`rounded-2xl border p-3.5 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isDone
                      ? 'border-emerald-200/80 bg-emerald-50/40'
                      : 'border-zinc-200/80 bg-white hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={busyTaskId === task.id}
                      onClick={() => handleToggleTask(task)}
                      className={`mt-0.5 h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isDone
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-zinc-300 hover:border-zinc-900 bg-white'
                      }`}
                    >
                      {isDone && <Check size={12} weight="bold" />}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-800">
                          {task.course_code}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                            task.kind === 'revision'
                              ? 'bg-amber-50 text-amber-800'
                              : task.kind === 'practice'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          {task.badge || task.kind}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500 font-medium">
                          <Clock size={11} />
                          {task.duration_minutes}m
                        </span>
                      </div>

                      <div
                        className={`text-sm font-semibold leading-snug ${
                          isDone ? 'line-through text-zinc-400' : 'text-zinc-900'
                        }`}
                      >
                        {task.topic_name}
                      </div>
                      <p className="text-[11.5px] text-zinc-500 leading-snug">{task.reason}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (task.action_target === 'quiz_modal') {
                        onLaunchQuizTask?.(task);
                      } else {
                        onLaunchLearnTask?.(task);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    {task.action_target === 'quiz_modal' ? (
                      <>
                        <Lightning size={12} weight="fill" />
                        <span>Start Drill</span>
                      </>
                    ) : (
                      <>
                        <BookOpen size={12} weight="bold" />
                        <span>Study</span>
                      </>
                    )}
                    <ArrowRight size={12} weight="bold" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Early completion ahead-of-schedule trigger */}
          {plan?.is_completed && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-emerald-900 font-medium">
                <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                <span>All planned tasks completed ahead of schedule!</span>
              </div>
              <button
                type="button"
                onClick={handleBonusTask}
                disabled={addingBonus}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
              >
                {addingBonus ? (
                  <CircleNotch size={12} className="animate-spin" />
                ) : (
                  <Play size={12} weight="fill" />
                )}
                <span>Pull Tomorrow&apos;s Priority (+25m)</span>
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default DailyStudyPlanCard;
