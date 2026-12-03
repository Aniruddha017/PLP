import csCurriculum from '../data/csSubjects.json';
import { supabase } from '../utils/supabase';
import analyticsService from './analyticsService';
import syllabusService from './syllabusService';
import timetableService from './timetableService';
import journeyService from './journeyService';

const ENROLLED_STORAGE_PREFIX = 'plp_enrolled_courses_';

function normalizeName(str) {
  return (str || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findCurriculumSubject(subjectName) {
  const target = normalizeName(subjectName);
  if (!target) return null;

  for (const yr of csCurriculum) {
    for (const subj of yr.subjects) {
      const candidate = normalizeName(subj.name);
      if (
        candidate === target ||
        candidate.includes(target) ||
        target.includes(candidate)
      ) {
        return { ...subj, year: yr.year };
      }
    }
  }
  return null;
}

export function isSubjectTopicConversation(chat) {
  return Boolean(
    chat &&
      (chat.chat_type === 'subject_topic' ||
        (chat.subject && chat.subject !== 'General Study' && chat.subject !== 'General'))
  );
}

export function getPinnedEnrollments(userId) {
  if (!userId || typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${ENROLLED_STORAGE_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setCourseEnrolled(userId, subjectName, enroll = true) {
  if (!userId || !subjectName || typeof window === 'undefined') return [];
  const current = getPinnedEnrollments(userId);
  const exists = current.some((c) => normalizeName(c) === normalizeName(subjectName));
  let next;
  if (enroll) {
    next = exists ? current : [...current, subjectName];
  } else {
    next = current.filter((c) => normalizeName(c) !== normalizeName(subjectName));
  }
  localStorage.setItem(`${ENROLLED_STORAGE_PREFIX}${userId}`, JSON.stringify(next));
  return next;
}

export async function markTopicCompletedInMastery(userId, subject, topicName, completed = true) {
  if (!userId || !subject || !topicName) return null;

  try {
    const res = await journeyService.markSyllabusComplete({
      subject,
      topic: topicName,
      completed,
    });
    if (res) return res;
  } catch (apiErr) {
    console.warn('[homeDashboardService] Journey syllabus-complete fallback:', apiErr?.message);
  }

  // Fallback direct Supabase update preserving verified mastery (never hardcodes 100%)
  try {
    const { data: existing } = await supabase
      .from('student_topic_mastery')
      .select('mastery_percentage, status')
      .eq('user_id', userId)
      .eq('subject', subject)
      .eq('topic_name', topicName)
      .maybeSingle();

    const verifiedMastery = existing?.mastery_percentage ?? 0;
    const status = existing?.status || (verifiedMastery >= 55 ? 'In Review' : 'Up Next');
    const payload = {
      user_id: userId,
      subject,
      topic_name: topicName,
      syllabus_completed: Boolean(completed),
      syllabus_completed_at: completed ? new Date().toISOString() : null,
      mastery_percentage: verifiedMastery,
      status,
    };

    const { data, error } = await supabase
      .from('student_topic_mastery')
      .upsert(payload, { onConflict: 'user_id,subject,topic_name' })
      .select()
      .single();
    if (error) throw error;
    return data;
  } catch (err) {
    console.warn('[homeDashboardService] Failed to update topic syllabus completion:', err);
    return null;
  }
}

export const homeDashboardService = {
  /**
   * Aggregates Home launchpad state without duplicating ProgressView's analytics charts:
   * - lastSession: last opted-into subject/topic conversation
   * - enrolledCourses: courses + syllabus completion %
   * - todaySlots: today's scheduled slots from the active timetable
   * - masterySnapshot: compact summary linking to ProgressView
   */
  async loadHomeData({ userId, userProfile, conversations = [] }) {
    const [syllabi, analytics, activeTimetable] = await Promise.all([
      syllabusService.listSyllabi().catch(() => []),
      analyticsService.getStudentAnalytics(userId).catch(() => null),
      timetableService.getActiveTimetable().catch(() => null),
    ]);

    const masteryTopics = analytics?.topics || [];
    const customSyllabi = Array.isArray(syllabi) ? syllabi : [];

    // 1. Collect all enrolled course names (preserving custom syllabus names first)
    const courseEntries = new Map(); // normalizedKey -> metadata

    const registerCourse = (name, extra = {}) => {
      if (!name || name === 'General' || name === 'General Study' || name === 'AI Tutor') return;
      const key = normalizeName(name);
      if (!key) return;
      const existing = courseEntries.get(key);
      if (!existing) {
        courseEntries.set(key, { name, ...extra });
      } else {
        courseEntries.set(key, {
          ...existing,
          ...extra,
          // Prefer custom syllabus canonical name if available
          name: extra.source === 'syllabus' ? name : existing.name,
        });
      }
    };

    customSyllabi.forEach((syl) => {
      const topics = (syl.units || []).flatMap((u) =>
        (u.topics || []).map((t) => ({
          name: t.topic_name,
          unitTitle: `Unit ${u.unit_number}: ${u.title}`,
          syllabusTopicId: t.id,
        }))
      );
      registerCourse(syl.subject_name, {
        source: 'syllabus',
        syllabusId: syl.id,
        courseCode: syl.course_code || null,
        semester: syl.semester || null,
        unitCount: (syl.units || []).length,
        topics,
      });
    });

    // Onboarding profile subjects & manually pinned courses
    const profileSubjects = [
      ...(Array.isArray(userProfile?.subjects_of_interest) ? userProfile.subjects_of_interest : []),
      ...(Array.isArray(userProfile?.weak_subjects) ? userProfile.weak_subjects : []),
      ...getPinnedEnrollments(userId),
    ];
    profileSubjects.forEach((subjName) => registerCourse(subjName, { source: 'enrolled' }));

    // Courses from active subject conversations & mastery records
    const subjectConversations = conversations.filter(isSubjectTopicConversation);
    subjectConversations.forEach((c) => registerCourse(c.subject, { source: 'active' }));
    masteryTopics.forEach((m) => registerCourse(m.subject, { source: 'active' }));

    // 2. Compute syllabus completion % per course
    const enrolledCourses = Array.from(courseEntries.values()).map((course) => {
      let topicObjects = course.topics || [];
      let matchedCurriculum = null;

      if (topicObjects.length === 0) {
        matchedCurriculum = findCurriculumSubject(course.name);
        if (matchedCurriculum) {
          topicObjects = matchedCurriculum.topics.map((t) => ({ name: t }));
        }
      }

      // Also include any mastery/chat topics recorded under this course that aren't in the static list
      const knownKeys = new Set(topicObjects.map((t) => normalizeName(t.name)));
      const courseKey = normalizeName(course.name);

      const matchingMastery = masteryTopics.filter(
        (m) => normalizeName(m.subject) === courseKey
      );
      const matchingChats = subjectConversations.filter(
        (c) => normalizeName(c.subject) === courseKey
      );

      matchingMastery.forEach((m) => {
        const tKey = normalizeName(m.topic_name);
        if (tKey && !knownKeys.has(tKey)) {
          knownKeys.add(tKey);
          topicObjects.push({ name: m.topic_name });
        }
      });

      const totalTopics = topicObjects.length;
      let completedCount = 0;
      let startedCount = 0;
      let nextTopic = topicObjects[0] || null;

      for (const t of topicObjects) {
        const tKey = normalizeName(t.name);
        const mRecord = matchingMastery.find((m) => normalizeName(m.topic_name) === tKey);
        const cRecord = matchingChats.find(
          (c) => normalizeName(c.topic || c.title) === tKey
        );

        const isCompleted =
          Boolean(mRecord) &&
          (Boolean(mRecord.syllabus_completed) ||
            mRecord.mastery_percentage >= 70 ||
            mRecord.status === 'Mastered');
        const isStarted = isCompleted || Boolean(mRecord) || Boolean(cRecord);

        if (isCompleted) {
          completedCount += 1;
        }
        if (isStarted) {
          startedCount += 1;
        } else if (!nextTopic || nextTopic === topicObjects[0]) {
          // Pick the first unstarted topic as "next up"
          if (startedCount > 0) {
            nextTopic = t;
          }
        }
      }

      // If all started, ensure nextTopic falls back cleanly
      if (completedCount === totalTopics && totalTopics > 0) {
        nextTopic = topicObjects[topicObjects.length - 1];
      }

      const completionPercent =
        totalTopics > 0
          ? Math.min(100, Math.round((completedCount / totalTopics) * 100))
          : 0;

      const latestChat = matchingChats[0] || null;

      return {
        name: matchedCurriculum?.name && course.source !== 'syllabus' ? matchedCurriculum.name : course.name,
        displayName: course.name,
        source: course.source,
        syllabusId: course.syllabusId || null,
        courseCode: course.courseCode || null,
        semester: course.semester || null,
        unitCount: course.unitCount || null,
        totalTopics,
        completedTopics: completedCount,
        startedTopics: startedCount,
        completionPercent,
        nextTopic: nextTopic?.name || null,
        nextTopicMeta: nextTopic || null,
        lastChat: latestChat,
        allTopicNames: topicObjects.map((t) => t.name),
      };
    });

    // Sort: courses with recent activity or progress first, then custom syllabi
    enrolledCourses.sort((a, b) => {
      const aTime = a.lastChat?.updated_at ? new Date(a.lastChat.updated_at).getTime() : 0;
      const bTime = b.lastChat?.updated_at ? new Date(b.lastChat.updated_at).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      if (b.completionPercent !== a.completionPercent) return b.completionPercent - a.completionPercent;
      return (b.source === 'syllabus' ? 1 : 0) - (a.source === 'syllabus' ? 1 : 0);
    });

    // 3. Determine "Last Course / Topic Opted Into"
    let lastSession = null;
    if (subjectConversations.length > 0) {
      const recent = subjectConversations[0];
      const matchingCourse = enrolledCourses.find(
        (c) => normalizeName(c.displayName) === normalizeName(recent.subject) || normalizeName(c.name) === normalizeName(recent.subject)
      );
      lastSession = {
        conversationId: recent.id,
        subject: recent.subject,
        topic: recent.topic || recent.title,
        updatedAt: recent.updated_at || recent.created_at,
        completionPercent: matchingCourse?.completionPercent ?? 0,
        completedTopics: matchingCourse?.completedTopics ?? 0,
        totalTopics: matchingCourse?.totalTopics ?? 0,
        source: matchingCourse?.source || 'curriculum',
      };
    } else if (enrolledCourses.length > 0) {
      const first = enrolledCourses[0];
      lastSession = {
        conversationId: null,
        subject: first.displayName,
        topic: first.nextTopic || first.displayName,
        updatedAt: null,
        completionPercent: first.completionPercent,
        completedTopics: first.completedTopics,
        totalTopics: first.totalTopics,
        source: first.source,
      };
    }

    // 4. Today's timetable slots
    const weekdayNames = [
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ];
    const todayName = weekdayNames[new Date().getDay()];
    const todayDayEntry = (activeTimetable?.schedule || []).find(
      (d) => d.day?.toLowerCase() === todayName.toLowerCase()
    );
    const todaySlots = (todayDayEntry?.slots || [])
      .filter((s) => s.type !== 'break')
      .slice(0, 4);

    // 5. Compact Progress Snapshot (linking to ProgressView)
    const masterySnapshot = {
      averageMastery: analytics?.averageMastery ?? 0,
      masteredCount: analytics?.masteredCount ?? 0,
      inReviewCount: analytics?.inReviewCount ?? 0,
      totalQuizzes: analytics?.quizzes?.length ?? 0,
    };

    return {
      lastSession,
      enrolledCourses,
      todayName,
      todaySlots,
      hasActiveTimetable: Boolean(activeTimetable),
      masterySnapshot,
    };
  },
};

export default homeDashboardService;
