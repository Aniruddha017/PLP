import { useState, useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import homeDashboardService from '../../services/homeDashboardService';
import { NextSubjectCard } from './NextSubjectCard';
import { DailyStudyPlanCard } from './DailyStudyPlanCard';
import {
  ArrowRight,
  BookOpen,
  Books,
  CalendarBlank,
  ChartLineUp,
  ChatCircleDots,
  CircleNotch,
  Clock,
  GraduationCap,
  PaperPlaneTilt,
  Play,
  Plus,
  Sparkle,
} from '../icons';

function formatRelativeTime(isoString) {
  if (!isoString) return 'Ready to start';
  const diffMs = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

export const HomeView = ({
  conversations = [],
  onQuickDoubt,
  onResumeChat,
  onStartTopic,
  onOpenSubjects,
  onOpenTimetable,
  onOpenProgress,
  onOpenCheckpointQuiz,
  onOpenMobileMenu,
  dailyRefreshKey = 0,
}) => {
  const { user, userProfile } = useAuth();
  const [doubtInput, setDoubtInput] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);

  const firstName = (
    userProfile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.email?.split('@')[0] ||
    'Learner'
  ).split(' ')[0];

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const load = async () => {
      try {
        setLoading(true);
        const data = await homeDashboardService.loadHomeData({
          userId: user.id,
          userProfile,
          conversations,
        });
        if (!cancelled) {
          setDashboard(data);
        }
      } catch (err) {
        console.warn('[HomeView] Failed to load dashboard data:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [user?.id, userProfile, conversations]);

  const handleDoubtSubmit = (e) => {
    e.preventDefault();
    const trimmed = doubtInput.trim();
    if (!trimmed) return;
    setDoubtInput('');
    onQuickDoubt?.(trimmed);
  };

  const lastSession = dashboard?.lastSession || null;
  const enrolledCourses = dashboard?.enrolledCourses || [];
  const todaySlots = dashboard?.todaySlots || [];
  const snapshot = dashboard?.masterySnapshot || {
    averageMastery: 0,
    masteredCount: 0,
    inReviewCount: 0,
    totalQuizzes: 0,
  };

  return (
    <div className="flex-1 overflow-y-auto bg-white px-4 py-6 sm:px-8 sm:py-8 text-left select-none">
      <div className="max-w-5xl mx-auto w-full space-y-7">
        {/* Top Greeting & Quick General Doubt Launcher */}
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider mb-1">
                {onOpenMobileMenu && (
                  <button
                    type="button"
                    onClick={onOpenMobileMenu}
                    className="md:hidden mr-1 px-2 py-0.5 rounded-md border border-zinc-200 text-zinc-700"
                  >
                    Menu
                  </button>
                )}
                <Sparkle size={13} weight="fill" className="text-zinc-700" />
                <span>
                  {userProfile?.year_of_study ? `Year ${userProfile.year_of_study}` : 'B.Tech'}
                  {userProfile?.semester ? ` • Sem ${userProfile.semester}` : ''}
                  {userProfile?.branch ? ` • ${userProfile.branch.replace(/\s*\(.*?\)/, '')}` : ''}
                </span>
              </div>
              <h1 className="font-display font-bold text-2xl sm:text-3xl text-zinc-900 tracking-tight">
                Welcome back, {firstName}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                Pick up your last course right where you paused, or ask a quick doubt anytime.
              </p>
            </div>
          </div>

          {/* Quick General Doubt Input Bar */}
          <form
            onSubmit={handleDoubtSubmit}
            className="flex items-center gap-2 rounded-2xl border border-zinc-200/90 bg-zinc-50/70 p-2 pl-4 focus-within:border-zinc-900 focus-within:bg-white transition-all shadow-xs"
          >
            <ChatCircleDots size={18} className="text-zinc-400 shrink-0" />
            <input
              type="text"
              value={doubtInput}
              onChange={(e) => setDoubtInput(e.target.value)}
              placeholder="Ask a quick general doubt (e.g., Difference between mutex and semaphore?)..."
              className="flex-1 bg-transparent text-xs sm:text-sm text-zinc-900 placeholder:text-zinc-400 outline-none py-1.5"
            />
            <button
              type="submit"
              disabled={!doubtInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              <span>Ask Doubt</span>
              <PaperPlaneTilt size={13} weight="bold" />
            </button>
          </form>
        </div>

        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center text-zinc-400 text-xs gap-2">
            <CircleNotch size={22} className="animate-spin text-zinc-800" />
            <span>Loading your enrolled courses and progress...</span>
          </div>
        ) : (
          <>
            {/* 1. Continue Where You Left Off */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Continue Where You Left Off
                </h2>
              </div>

              {lastSession ? (
                <div className="rounded-3xl bg-zinc-900 text-white p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div className="space-y-2.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-zinc-200">
                        <BookOpen size={12} weight="fill" />
                        <span>{lastSession.subject}</span>
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {lastSession.conversationId
                          ? `Last studied ${formatRelativeTime(lastSession.updatedAt)}`
                          : 'Suggested next topic'}
                      </span>
                    </div>

                    <h3 className="font-display font-bold text-lg sm:text-xl text-white truncate">
                      {lastSession.topic}
                    </h3>

                    {lastSession.totalTopics > 0 && (
                      <div className="space-y-1.5 max-w-md pt-0.5">
                        <div className="flex items-center justify-between text-[11px] text-zinc-300">
                          <span>
                            Course completion: {lastSession.completedTopics} / {lastSession.totalTopics} topics
                          </span>
                          <span className="font-mono font-bold text-white">
                            {lastSession.completionPercent}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                            style={{ width: `${lastSession.completionPercent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (lastSession.conversationId) {
                        onResumeChat?.(lastSession.conversationId);
                      } else {
                        onStartTopic?.(lastSession.subject, lastSession.topic);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-white text-zinc-900 hover:bg-zinc-100 text-xs font-bold transition-all cursor-pointer shrink-0 shadow-sm active:scale-95"
                  >
                    <Play size={13} weight="fill" />
                    <span>{lastSession.conversationId ? 'Resume Topic' : 'Start Course'}</span>
                    <ArrowRight size={14} weight="bold" />
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/70 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="font-semibold text-sm text-zinc-900">No course started yet</h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Pick a subject or upload your university syllabus to start tracking course completion.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSubjects}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer shrink-0"
                  >
                    <Books size={14} weight="bold" />
                    <span>Browse Subjects</span>
                  </button>
                </div>
              )}
            </section>

            {/* 2. Personalized Daily Study Plan ("What Should I Study Today?") */}
            <DailyStudyPlanCard
              userProfile={userProfile}
              refreshKey={dailyRefreshKey}
              onLaunchLearnTask={(task) => {
                if (onOpenSubjects) {
                  onOpenSubjects(task.subject_name || task.course_name || '');
                } else {
                  onStartTopic?.(task.subject_name || task.course_name, task.topic_name);
                }
              }}
              onLaunchQuizTask={(task) =>
                onOpenCheckpointQuiz?.({
                  courseCode: task.course_code,
                  subject: task.subject_name || task.course_name,
                  mode: task.quiz_mode || 'topic',
                  unitNumber: task.unit_number,
                  topicName: task.topic_name,
                  autoStart: true,
                })
              }
            />

            {/* 3. ML Next Subject Predictor */}
            <NextSubjectCard
              userProfile={userProfile}
              onStartTopic={onStartTopic}
              onOpenSubjects={onOpenSubjects}
            />

            {/* 3. Enrolled Courses & Syllabus Completion % */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-base sm:text-lg text-zinc-900">
                    Your Enrolled Courses
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Syllabus coverage across your active subjects and uploaded courses
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenSubjects?.()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors cursor-pointer shrink-0"
                >
                  <Plus size={13} weight="bold" />
                  <span>Manage Courses</span>
                </button>
              </div>

              {enrolledCourses.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-8 text-center space-y-3">
                  <GraduationCap size={28} className="mx-auto text-zinc-400" />
                  <div>
                    <p className="text-sm font-semibold text-zinc-800">No enrolled courses yet</p>
                    <p className="text-xs text-zinc-500 mt-1">
                      Enroll in subjects from the curriculum browser or upload a semester syllabus PDF.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSubjects?.()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer"
                  >
                    <span>Explore Subjects</span>
                    <ArrowRight size={13} weight="bold" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {enrolledCourses.map((course) => (
                    <div
                      key={course.displayName}
                      className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-xs hover:border-zinc-300 transition-colors flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-display font-bold text-sm sm:text-base text-zinc-900 truncate">
                              {course.displayName}
                            </h3>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                  course.source === 'syllabus'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-zinc-100 text-zinc-600 border-zinc-200'
                                }`}
                              >
                                {course.source === 'syllabus' ? 'Uploaded Syllabus' : 'Curriculum'}
                              </span>
                              {course.courseCode && (
                                <span className="text-[10px] font-mono text-zinc-500">
                                  {course.courseCode}
                                </span>
                              )}
                              {course.startedTopics > 0 && course.completedTopics < course.totalTopics && (
                                <span className="text-[10px] text-zinc-400">
                                  • {course.startedTopics} started
                                </span>
                              )}
                            </div>
                          </div>

                          <span className="font-mono font-bold text-sm text-zinc-900 shrink-0">
                            {course.completionPercent}%
                          </span>
                        </div>

                        {/* Syllabus Progress Bar */}
                        <div className="space-y-1.5">
                          <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-zinc-900 transition-all duration-500"
                              style={{ width: `${course.completionPercent}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-500">
                            <span>
                              {course.totalTopics > 0
                                ? `${course.completedTopics} / ${course.totalTopics} topics completed`
                                : 'Custom topic study'}
                            </span>
                            {course.nextTopic && (
                              <span className="truncate max-w-[55%] text-zinc-400">
                                Next: {course.nextTopic}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                        <button
                          type="button"
                          onClick={() => onOpenSubjects?.(course.displayName)}
                          className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          View Syllabus
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (course.lastChat) {
                              onResumeChat?.(course.lastChat.id);
                            } else if (course.nextTopic) {
                              onStartTopic?.(
                                course.displayName,
                                course.nextTopic,
                                course.nextTopicMeta
                                  ? {
                                      syllabusId: course.syllabusId,
                                      syllabusTopicId: course.nextTopicMeta.syllabusTopicId,
                                      unitTitle: course.nextTopicMeta.unitTitle,
                                      subjectTopics: course.allTopicNames,
                                    }
                                  : { subjectTopics: course.allTopicNames }
                              );
                            } else {
                              onOpenSubjects?.(course.displayName);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <span>{course.lastChat ? 'Continue' : 'Start Topic'}</span>
                          <ArrowRight size={12} weight="bold" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. Today's Timetable Slots */}
            <section className="rounded-3xl border border-zinc-200/80 bg-zinc-50/50 p-5 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarBlank size={18} weight="bold" className="text-zinc-800" />
                  <div>
                    <h2 className="font-display font-bold text-sm sm:text-base text-zinc-900">
                      Today&apos;s Study Plan ({dashboard?.todayName})
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenTimetable}
                  className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Full Timetable</span>
                  <ArrowRight size={12} weight="bold" />
                </button>
              </div>

              {todaySlots.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {todaySlots.map((slot, idx) => (
                    <div
                      key={slot.id || idx}
                      className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-zinc-500">
                          <Clock size={11} />
                          <span>
                            {slot.start_time} – {slot.end_time}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-zinc-900 truncate mt-0.5">
                          {slot.topic || slot.subject}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">{slot.subject}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartTopic?.(slot.subject, slot.topic || slot.subject)}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        Start
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-dashed border-zinc-200 bg-white p-4 text-xs text-zinc-500">
                  <span>
                    {dashboard?.hasActiveTimetable
                      ? `No study sessions scheduled for ${dashboard.todayName}.`
                      : 'Generate an AI weekly timetable tailored to your weak subjects and daily study time.'}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenTimetable}
                    className="px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-auto"
                  >
                    {dashboard?.hasActiveTimetable ? 'View Schedule' : 'Generate Timetable'}
                  </button>
                </div>
              )}
            </section>

            {/* 4. Compact Progress Snapshot Banner (Links directly to ProgressView) */}
            <button
              type="button"
              onClick={onOpenProgress}
              className="w-full rounded-2xl border border-zinc-200/90 bg-white hover:border-zinc-400 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left transition-colors cursor-pointer group shadow-xs"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-800 shrink-0">
                  <ChartLineUp size={18} weight="bold" />
                </span>
                <div>
                  <div className="text-xs font-bold text-zinc-900">
                    Learning &amp; Retention Snapshot
                  </div>
                  <div className="text-xs text-zinc-500 mt-0.5">
                    <span className="font-mono font-semibold text-zinc-800">
                      {snapshot.averageMastery}%
                    </span>{' '}
                    Avg Mastery • {snapshot.masteredCount} Mastered • {snapshot.inReviewCount} In Review •{' '}
                    {snapshot.totalQuizzes} Quizzes Taken
                  </div>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700 group-hover:text-black shrink-0">
                <span>View Full Analytics in Progress</span>
                <ArrowRight
                  size={13}
                  weight="bold"
                  className="transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default HomeView;
