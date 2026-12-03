import { supabase } from '../utils/supabase';

const LOCAL_NOTES_PREFIX = 'plp_topic_notes_';
let remoteNotesAvailable = true;

function getLocalKey(userId, subject, topicName) {
  return `${LOCAL_NOTES_PREFIX}${userId || 'anon'}_${subject}_${topicName}`;
}

function isMissingTableError(err) {
  const code = err?.code || '';
  const msg = err?.message || '';
  return code === 'PGRST205' || code === '42P01' || /404|not found|does not exist/i.test(msg);
}

export const courseNotesService = {
  async getTopicNotes(userId, subject, topicName) {
    if (!subject || !topicName) return '';
    if (userId && remoteNotesAvailable) {
      try {
        const { data, error, status } = await supabase
          .from('student_topic_notes')
          .select('notes_markdown')
          .eq('user_id', userId)
          .eq('subject', subject)
          .eq('topic_name', topicName)
          .maybeSingle();

        if (status === 404 || isMissingTableError(error)) {
          remoteNotesAvailable = false;
        } else if (!error && data) {
          return data.notes_markdown || '';
        }
      } catch (err) {
        if (isMissingTableError(err)) remoteNotesAvailable = false;
        console.warn('[courseNotesService] Remote notes read fallback:', err);
      }
    }

    if (typeof window !== 'undefined') {
      return localStorage.getItem(getLocalKey(userId, subject, topicName)) || '';
    }
    return '';
  },

  async saveTopicNotes(userId, subject, topicName, notesMarkdown) {
    if (!subject || !topicName) return false;
    if (typeof window !== 'undefined') {
      localStorage.setItem(getLocalKey(userId, subject, topicName), notesMarkdown || '');
    }

    if (!userId || !remoteNotesAvailable) return true;
    try {
      const { error, status } = await supabase
        .from('student_topic_notes')
        .upsert(
          {
            user_id: userId,
            subject,
            topic_name: topicName,
            notes_markdown: notesMarkdown || '',
          },
          { onConflict: 'user_id,subject,topic_name' }
        );
      if (status === 404 || isMissingTableError(error)) {
        remoteNotesAvailable = false;
        return true;
      }
      if (error) throw error;
      return true;
    } catch (err) {
      if (isMissingTableError(err)) remoteNotesAvailable = false;
      console.warn('[courseNotesService] Saved locally; remote notes warning:', err);
      return true;
    }
  },
};

export default courseNotesService;
