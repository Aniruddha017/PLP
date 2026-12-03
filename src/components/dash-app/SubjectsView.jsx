import { useState, useEffect } from 'react';
import csCurriculum from '../../data/csSubjects.json';
import { useAuth } from '../auth/AuthContext';
import syllabusService from '../../services/syllabusService';
import { getPinnedEnrollments, setCourseEnrolled } from '../../services/homeDashboardService';
import { CourseView } from './CourseView';
import {
  GraduationCap,
  Sparkle,
  ArrowRight,
  UploadSimple,
  Trash,
  Export,
  FileText,
  CircleNotch,
  CaretDown,
  Check,
  Plus,
  X,
} from '../icons';

const IMPORTANCE_STYLES = {
  high: 'bg-rose-50 text-rose-700 border-rose-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-zinc-100 text-zinc-600 border-zinc-200',
};

export const SubjectsView = ({
  onExportCoursePdf,
  onSyllabiUpdated,
  initialSearch = '',
  topicMasteryList = [],
  conversations = [],
  messagesByChat = {},
  isThinking = false,
  onToggleTopicComplete,
  onAskTutorInCourse,
}) => {
  const { user, userProfile } = useAuth();
  const initialYear = initialSearch
    ? 'all'
    : userProfile?.year_of_study
    ? String(userProfile.year_of_study)
    : 'all';
  const [selectedYear, setSelectedYear] = useState(initialYear);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [pinnedCourses, setPinnedCourses] = useState(() => getPinnedEnrollments(user?.id));
  const [activeCourseState, setActiveCourseState] = useState(null); // { course, initialTopicName }

  const isSubjectEnrolled = (subjName) => {
    const norm = subjName.toLowerCase();
    const fromProfile = [
      ...(Array.isArray(userProfile?.subjects_of_interest) ? userProfile.subjects_of_interest : []),
      ...(Array.isArray(userProfile?.weak_subjects) ? userProfile.weak_subjects : []),
    ];
    return (
      pinnedCourses.some((c) => c.toLowerCase() === norm) ||
      fromProfile.some((c) => c.toLowerCase() === norm)
    );
  };

  const handleToggleEnroll = (subjName) => {
    if (!user?.id) return;
    const currentlyPinned = pinnedCourses.some((c) => c.toLowerCase() === subjName.toLowerCase());
    const next = setCourseEnrolled(user.id, subjName, !currentlyPinned);
    setPinnedCourses(next);
  };

  // Custom uploaded syllabi
  const [customSyllabi, setCustomSyllabi] = useState([]);
  const [loadingSyllabi, setLoadingSyllabi] = useState(false);
  const [showUploadPanel, setShowUploadPanel] = useState(false);

  // Upload form state
  const [file, setFile] = useState(null);
  const [subjectHint, setSubjectHint] = useState('');
  const [semesterHint, setSemesterHint] = useState(
    userProfile?.semester ? String(userProfile.semester) : ''
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [expandedUnits, setExpandedUnits] = useState({});

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const fetchSyllabi = async () => {
      setLoadingSyllabi(true);
      try {
        const data = await syllabusService.listSyllabi();
        if (!cancelled) {
          setCustomSyllabi(data);
          onSyllabiUpdated?.(data);
        }
      } catch (err) {
        console.warn('Failed to load custom syllabi:', err);
      } finally {
        if (!cancelled) setLoadingSyllabi(false);
      }
    };
    fetchSyllabi();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!file) {
      setUploadError('Please choose a PDF, DOCX, or TXT syllabus file.');
      return;
    }

    setUploading(true);
    setUploadError('');
    try {
      const created = await syllabusService.uploadSyllabus({
        file,
        subjectName: subjectHint,
        semester: semesterHint,
        academicYear: userProfile?.year_of_study || '',
        universityName: userProfile?.college_name || '',
      });
      const next = [created, ...customSyllabi];
      setCustomSyllabi(next);
      onSyllabiUpdated?.(next);
      setFile(null);
      setSubjectHint('');
      setShowUploadPanel(false);
    } catch (err) {
      setUploadError(err.message || 'Failed to parse syllabus.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteSyllabus = async (syllabusId) => {
    try {
      await syllabusService.deleteSyllabus(syllabusId);
      const next = customSyllabi.filter((s) => s.id !== syllabusId);
      setCustomSyllabi(next);
      onSyllabiUpdated?.(next);
    } catch (err) {
      console.warn('Could not delete syllabus:', err);
    }
  };

  const toggleUnit = (unitId) => {
    setExpandedUnits((prev) => ({ ...prev, [unitId]: !prev[unitId] }));
  };

  const openSyllabusCourse = (syllabus, topicName = null) => {
    setActiveCourseState({
      initialTopicName: topicName,
      course: {
        type: 'syllabus',
        syllabusId: syllabus.id,
        subjectName: syllabus.subject_name,
        courseCode: syllabus.course_code,
        semester: syllabus.semester,
        units: (syllabus.units || []).map((u) => ({
          ...u,
          title: `Unit ${u.unit_number}: ${u.title}`,
        })),
      },
    });
  };

  const openCurriculumCourse = (subj, topicName = null) => {
    setActiveCourseState({
      initialTopicName: topicName,
      course: {
        type: 'curriculum',
        syllabusId: null,
        subjectName: subj.name,
        courseCode: null,
        semester: null,
        units: [
          {
            id: subj.id,
            unit_number: 1,
            title: 'Course Chapters',
            topics: (subj.topics || []).map((t) => ({ topic_name: t })),
          },
        ],
      },
    });
  };

  const handleUnitGuideGenerated = (syllabusId, updatedUnit) => {
    const nextSyllabi = customSyllabi.map((s) => {
      if (s.id !== syllabusId) return s;
      return {
        ...s,
        units: (s.units || []).map((u) =>
          u.id === updatedUnit.id ? { ...u, topics: updatedUnit.topics } : u
        ),
      };
    });
    setCustomSyllabi(nextSyllabi);
    onSyllabiUpdated?.(nextSyllabi);

    setActiveCourseState((prev) => {
      if (!prev || prev.course?.syllabusId !== syllabusId) return prev;
      return {
        ...prev,
        course: {
          ...prev.course,
          units: (prev.course.units || []).map((u) =>
            u.id === updatedUnit.id ? { ...u, topics: updatedUnit.topics } : u
          ),
        },
      };
    });
  };

  if (activeCourseState) {
    return (
      <CourseView
        key={activeCourseState.course.subjectName + (activeCourseState.initialTopicName || '')}
        course={activeCourseState.course}
        initialTopicName={activeCourseState.initialTopicName}
        topicMasteryList={topicMasteryList}
        conversations={conversations}
        messagesByChat={messagesByChat}
        isThinking={isThinking}
        onBack={() => setActiveCourseState(null)}
        onToggleTopicComplete={onToggleTopicComplete}
        onExportCoursePdf={onExportCoursePdf}
        onUnitGuideGenerated={handleUnitGuideGenerated}
        onAskTutorInCourse={onAskTutorInCourse}
      />
    );
  }

  const filteredCustomSyllabi = customSyllabi.filter((s) => {
    if (selectedYear !== 'all' && s.academic_year && String(s.academic_year) !== selectedYear) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      s.subject_name.toLowerCase().includes(q) ||
      (s.course_code || '').toLowerCase().includes(q) ||
      (s.units || []).some(
        (u) =>
          u.title.toLowerCase().includes(q) ||
          (u.topics || []).some((t) => t.topic_name.toLowerCase().includes(q))
      )
    );
  });

  const filteredYears = csCurriculum.filter((y) => {
    if (selectedYear !== 'all' && String(y.year) !== selectedYear) return false;
    return true;
  });

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 text-left bg-white select-none">
      <div className="max-w-5xl mx-auto w-full space-y-8">
        {/* Header Hero Banner */}
        <div className="relative rounded-3xl bg-zinc-900 text-white p-6 sm:p-8 overflow-hidden shadow-sm">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-zinc-200 mb-3 backdrop-blur-xs">
                <Sparkle size={14} weight="fill" className="text-zinc-200" />
                <span>Dynamic University Curriculum & Topic Studio</span>
              </div>
              <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight text-white">
                Subjects & University Syllabus
              </h1>
              <p className="mt-2 text-xs sm:text-sm text-zinc-300 leading-relaxed font-sans">
                Upload your college syllabus PDF to extract units & exam weightage, or explore the B.Tech CS curriculum. Click any topic to open its dedicated Topic Study Studio.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowUploadPanel((v) => !v)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-zinc-900 hover:bg-zinc-100 text-xs font-bold shadow-sm transition-colors cursor-pointer shrink-0 self-start md:self-center"
            >
              <UploadSimple size={15} weight="bold" />
              <span>{showUploadPanel ? 'Close Upload' : 'Upload University Syllabus'}</span>
            </button>
          </div>

          <div
            className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full opacity-20 blur-3xl"
            style={{ background: 'radial-gradient(circle, #ffffff 0%, transparent 70%)' }}
          />
        </div>

        {/* Upload University Syllabus Panel */}
        {showUploadPanel && (
          <form
            onSubmit={handleUploadSubmit}
            className="rounded-2xl border border-zinc-200 bg-zinc-50/80 p-5 space-y-4 animate-fadeIn"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-zinc-800" />
                <h2 className="font-display font-bold text-sm text-zinc-900">
                  Upload Syllabus PDF / DOCX / TXT
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadPanel(false)}
                className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {uploadError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {uploadError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="block text-[11px] font-semibold text-zinc-600 mb-1">
                  Syllabus File *
                </label>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-zinc-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-zinc-900 file:text-white hover:file:bg-black cursor-pointer bg-white border border-zinc-200 rounded-xl p-1"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 mb-1">
                  Subject Name (Optional)
                </label>
                <input
                  type="text"
                  value={subjectHint}
                  onChange={(e) => setSubjectHint(e.target.value)}
                  placeholder="Auto-detected if blank"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 outline-none focus:border-zinc-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 mb-1">
                  Semester (Optional)
                </label>
                <select
                  value={semesterHint}
                  onChange={(e) => setSemesterHint(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 outline-none focus:border-zinc-500 cursor-pointer"
                >
                  <option value="">Auto-detect</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={uploading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-black disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {uploading ? (
                  <>
                    <CircleNotch size={14} className="animate-spin" />
                    <span>Extracting Units & Topics...</span>
                  </>
                ) : (
                  <>
                    <Sparkle size={14} weight="fill" />
                    <span>Parse & Build Curriculum</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Filter Controls Bar */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-zinc-100 pb-4">
          <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
            {[
              { id: 'all', label: 'All Years' },
              { id: '1', label: '1st Year' },
              { id: '2', label: '2nd Year' },
              { id: '3', label: '3rd Year' },
              { id: '4', label: '4th Year' },
            ].map((tab) => {
              const active = selectedYear === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedYear(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-zinc-900 text-white shadow-2xs'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="w-full sm:w-64">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search topics or subjects..."
              className="w-full px-3.5 py-1.5 bg-zinc-100/90 rounded-xl text-xs text-zinc-800 placeholder:text-zinc-400 border border-zinc-200/80 outline-none focus:border-zinc-400 transition-colors"
            />
          </div>
        </div>

        {/* Uploaded University Syllabi Section */}
        {(loadingSyllabi || filteredCustomSyllabi.length > 0) && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white shadow-2xs">
                  <GraduationCap size={15} weight="fill" />
                </span>
                <div>
                  <h2 className="font-display font-bold text-base sm:text-lg text-zinc-900 leading-tight">
                    My University Syllabi
                  </h2>
                  <p className="text-[11.5px] text-zinc-500 font-medium">
                    Dynamically extracted from your uploaded syllabus PDFs
                  </p>
                </div>
              </div>
              {loadingSyllabi && <CircleNotch size={16} className="animate-spin text-zinc-400" />}
            </div>

            <div className="grid grid-cols-1 gap-4">
              {filteredCustomSyllabi.map((syllabus) => (
                <div
                  key={syllabus.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display font-bold text-base text-zinc-900">
                          {syllabus.subject_name}
                        </h3>
                        {syllabus.course_code && (
                          <span className="text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200">
                            {syllabus.course_code}
                          </span>
                        )}
                        {syllabus.semester && (
                          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Sem {syllabus.semester}
                          </span>
                        )}
                      </div>
                      {syllabus.university_name && (
                        <p className="text-[11.5px] text-zinc-500 mt-0.5">{syllabus.university_name}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openSyllabusCourse(syllabus)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-black text-white text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <span>Open Course</span>
                        <ArrowRight size={12} weight="bold" />
                      </button>
                      {onExportCoursePdf && (
                        <button
                          type="button"
                          onClick={() =>
                            onExportCoursePdf({
                              subjectName: syllabus.subject_name,
                              syllabusId: syllabus.id,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 hover:border-zinc-400 text-zinc-800 text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Export size={13} weight="bold" />
                          <span>Export Course PDF</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteSyllabus(syllabus.id)}
                        aria-label="Delete syllabus"
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Units Accordion */}
                  <div className="space-y-2">
                    {(syllabus.units || []).map((unit) => {
                      const isExpanded = expandedUnits[unit.id] ?? unit.unit_number === 1;
                      return (
                        <div
                          key={unit.id}
                          className="rounded-xl border border-zinc-200/80 bg-zinc-50/50 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => toggleUnit(unit.id)}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-zinc-100/70 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-zinc-900 text-white shrink-0">
                                Unit {unit.unit_number}
                              </span>
                              <span className="text-xs font-semibold text-zinc-900 truncate">
                                {unit.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10.5px] text-zinc-500 font-medium hidden sm:inline">
                                ~{unit.weightage_percent}% weight • {unit.hours_allocated}h
                              </span>
                              <CaretDown
                                size={14}
                                className={`text-zinc-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3.5 pb-3 pt-1 space-y-1.5 border-t border-zinc-200/60 bg-white">
                              {(unit.topics || []).map((topic) => (
                                <button
                                  key={topic.id}
                                  type="button"
                                  onClick={() => openSyllabusCourse(syllabus, topic.topic_name)}
                                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50/80 hover:bg-zinc-100 border border-zinc-200/60 text-left transition-colors group cursor-pointer text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0 pr-2">
                                    <span className="text-zinc-800 font-medium group-hover:text-black truncate">
                                      {topic.topic_name}
                                    </span>
                                    <span
                                      className={`text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full border capitalize shrink-0 ${
                                        IMPORTANCE_STYLES[topic.importance_level] || IMPORTANCE_STYLES.medium
                                      }`}
                                    >
                                      {topic.importance_level}
                                    </span>
                                  </div>
                                  <span className="flex items-center gap-1 text-[11px] font-semibold text-zinc-500 group-hover:text-black shrink-0">
                                    <span>Read Chapter</span>
                                    <ArrowRight size={12} weight="bold" />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Default B.Tech CS Curriculum */}
        <div className="space-y-10">
          {filteredYears.map((yearGroup) => {
            const subjects = yearGroup.subjects.filter((subj) => {
              if (!searchQuery.trim()) return true;
              const q = searchQuery.toLowerCase();
              const matchSubj =
                subj.name.toLowerCase().includes(q) || subj.description.toLowerCase().includes(q);
              const matchTopic = subj.topics.some((t) => t.toLowerCase().includes(q));
              return matchSubj || matchTopic;
            });

            if (subjects.length === 0) return null;

            return (
              <div key={yearGroup.year} className="space-y-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-100 border border-zinc-200/80 text-zinc-800 shadow-2xs font-bold text-xs">
                    Y{yearGroup.year}
                  </span>
                  <div>
                    <h2 className="font-display font-bold text-base sm:text-lg text-zinc-900 leading-tight">
                      {yearGroup.yearLabel}
                    </h2>
                    <p className="text-[11.5px] text-zinc-500 font-medium">
                      {yearGroup.description}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {subjects.map((subj) => (
                    <div
                      key={subj.id}
                      className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-xs hover:border-zinc-300 transition-colors flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2 gap-2">
                          <h3 className="font-display font-bold text-sm text-zinc-900 truncate">
                            {subj.name}
                          </h3>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleEnroll(subj.name)}
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                                isSubjectEnrolled(subj.name)
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-zinc-600 hover:text-zinc-900 border-zinc-200 hover:border-zinc-400'
                              }`}
                            >
                              {isSubjectEnrolled(subj.name) ? (
                                <>
                                  <Check size={10} weight="bold" />
                                  <span>Enrolled</span>
                                </>
                              ) : (
                                <>
                                  <Plus size={10} weight="bold" />
                                  <span>Enroll</span>
                                </>
                              )}
                            </button>
                            {onExportCoursePdf && (
                              <button
                                type="button"
                                onClick={() => onExportCoursePdf({ subjectName: subj.name })}
                                title="Export Course PDF"
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-zinc-600 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200/80 px-2 py-0.5 rounded-full border border-zinc-200/60 transition-colors cursor-pointer"
                              >
                                <Export size={11} weight="bold" />
                                <span>PDF</span>
                              </button>
                            )}
                            <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider bg-zinc-100 px-2 py-0.5 rounded-full border border-zinc-200/60">
                              {subj.topics.length} Topics
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-zinc-500 leading-relaxed mb-4">
                          {subj.description}
                        </p>

                        <div className="space-y-1.5 mb-2">
                          {subj.topics.map((topic) => (
                            <button
                              key={topic}
                              type="button"
                              onClick={() => openCurriculumCourse(subj, topic)}
                              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-50/80 hover:bg-zinc-100/90 border border-zinc-200/60 text-left transition-colors group cursor-pointer text-xs"
                            >
                              <span className="text-zinc-700 font-medium group-hover:text-zinc-900 truncate pr-2">
                                {topic}
                              </span>
                              <span className="flex items-center gap-1 text-[11px] font-semibold text-zinc-500 group-hover:text-black shrink-0">
                                <span>Read Chapter</span>
                                <ArrowRight size={12} weight="bold" className="transition-transform group-hover:translate-x-0.5" />
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="pt-3 mt-2 border-t border-zinc-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => openCurriculumCourse(subj)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 hover:text-black cursor-pointer"
                        >
                          <span>Open Full Course</span>
                          <ArrowRight size={12} weight="bold" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default SubjectsView;
