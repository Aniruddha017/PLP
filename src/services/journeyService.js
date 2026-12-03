import { supabase } from '../utils/supabase';

const CHATBOT_BASE_URL =
  import.meta.env.VITE_CHATBOT_API_URL ||
  (typeof window !== 'undefined' ? '/api/v1' : 'http://127.0.0.1:8000/api/v1');

async function getAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }
  } catch (err) {
    console.warn('[journeyService] Auth token lookup warning:', err);
  }
  return headers;
}

function apiUrl(path) {
  return `${CHATBOT_BASE_URL.replace(/\/+$/, '')}${path}`;
}

export const journeyService = {
  async getRoadmap() {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/journey/roadmap'), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Journey roadmap error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async getCheckpointDetail(courseCode) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl(`/journey/checkpoints/${encodeURIComponent(courseCode)}`), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Checkpoint detail error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async generateCheckpointAssessment({
    courseCode,
    mode = 'topic',
    unitNumber = null,
    topicName = null,
    questionCount = 8,
  }) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl(`/checkpoints/${encodeURIComponent(courseCode)}/assess/generate`), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode,
        unit_number: unitNumber,
        topic_name: topicName,
        question_count: questionCount,
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Assessment generation error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async evaluateCheckpointAssessment({
    courseCode,
    mode = 'topic',
    topicName = null,
    questions,
    studentAnswers,
  }) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl(`/checkpoints/${encodeURIComponent(courseCode)}/assess/evaluate`), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        mode,
        topic_name: topicName,
        questions,
        student_answers: studentAnswers,
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Assessment evaluation error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async getTodayDailyPlan(regenerate = false) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl(`/daily-plan/today${regenerate ? '?regenerate=true' : ''}`), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Daily plan error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async toggleDailyTask(taskId, completed) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl(`/daily-plan/tasks/${encodeURIComponent(taskId)}/status`), {
      method: 'POST',
      headers,
      body: JSON.stringify({ completed: Boolean(completed) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Task update error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async addDailyBonusTask() {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/daily-plan/bonus'), {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Bonus task error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async markSyllabusComplete({ subject, topic, completed = true, courseCode = null }) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/analytics/syllabus-complete'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subject,
        topic,
        completed: Boolean(completed),
        course_code: courseCode,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Syllabus completion error ${res.status}`);
    }
    return await res.json();
  },

  async saveExamDates(examDates) {
    const headers = await getAuthHeaders();
    const res = await fetch(apiUrl('/analytics/exam-dates'), {
      method: 'PUT',
      headers,
      body: JSON.stringify({ exam_dates: examDates || {} }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Exam date save error ${res.status}: ${txt || res.statusText}`);
    }
    return await res.json();
  },

  async listUnresolvedMistakes(courseCode = null) {
    const headers = await getAuthHeaders();
    const qs = courseCode ? `?course_code=${encodeURIComponent(courseCode)}` : '';
    const res = await fetch(apiUrl(`/mistakes/${qs}`), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return { mistakes: [] };
    }
    return await res.json();
  },
};

export default journeyService;
