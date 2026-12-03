import { supabase } from '../utils/supabase';

const API_BASE_URL = import.meta.env.VITE_CHATBOT_API_URL || '/api/v1';

async function getAuthHeaders() {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      return { Authorization: `Bearer ${session.access_token}` };
    }
  } catch (err) {
    console.warn('Could not retrieve Supabase token:', err);
  }
  return {};
}

export const syllabusService = {
  async listSyllabi() {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/syllabus/`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    return await res.json();
  },

  async uploadSyllabus({ file, subjectName = '', semester = '', academicYear = '', universityName = '' }) {
    if (!file) throw new Error('Please select a syllabus file (PDF, DOCX, or TXT).');

    const headers = await getAuthHeaders();
    const formData = new FormData();
    formData.append('file', file);
    if (subjectName.trim()) formData.append('subject_name', subjectName.trim());
    if (semester) formData.append('semester', String(semester));
    if (academicYear) formData.append('academic_year', String(academicYear));
    if (universityName.trim()) formData.append('university_name', universityName.trim());

    const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/syllabus/upload`, {
      method: 'POST',
      headers,
      body: formData,
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `Syllabus upload failed (${res.status})`);
    }
    return await res.json();
  },

  async deleteSyllabus(syllabusId) {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/syllabus/${syllabusId}`, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Failed to delete syllabus (${res.status})`);
    }
    return await res.json();
  },

  async generateUnitGuide(unitId) {
    const headers = await getAuthHeaders();
    const res = await fetch(`${API_BASE_URL.replace(/\/+$/, '')}/syllabus/units/${unitId}/generate-guide`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `Unit guide generation failed (${res.status})`);
    }
    return await res.json();
  },
};

export default syllabusService;
