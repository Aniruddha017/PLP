import { supabase } from '../utils/supabase';

/**
 * Production Service to manage Conversations, Messages, and Topic Mastery with Supabase.
 * Directly communicates with public.conversations, public.messages, and public.student_topic_mastery.
 */
export const conversationService = {
  /**
   * Fetch all conversations for the authenticated user from Supabase.
   */
  async getUserConversations(userId) {
    if (!userId) return [];

    try {
      let { data, error } = await supabase
        .from('conversations')
        .select('id, title, subject, topic, chat_type, syllabus_topic_id, is_bookmarked, created_at, updated_at')
        .order('updated_at', { ascending: false });

      // Fallback if syllabus_and_studio_migration.sql hasn't been applied yet
      if (error && /chat_type|syllabus_topic_id/i.test(error.message || '')) {
        const fallback = await supabase
          .from('conversations')
          .select('id, title, subject, topic, is_bookmarked, created_at, updated_at')
          .order('updated_at', { ascending: false });
        data = fallback.data;
        error = fallback.error;
      }

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('Error fetching conversations from Supabase:', err);
      return [];
    }
  },

  /**
   * Fetch chronological messages for a conversation thread from Supabase.
   */
  async getMessages(conversationId) {
    if (!conversationId) return [];

    try {
      const { data, error } = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, role, content, cards, key_insight, feedback, metadata, created_at')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (err) {
      console.warn('Error fetching messages for conversation:', conversationId, err);
      return [];
    }
  },

  /**
   * Create a new conversation thread in Supabase.
   */
  async createConversation(
    userId,
    { title, subject = 'General', topic = '', chatType = 'general', syllabusTopicId = null }
  ) {
    if (!userId) throw new Error('User ID is required');

    const payload = {
      user_id: userId,
      title: title || 'New Topic Inquiry',
      subject: subject || 'General',
      topic: topic || title || 'General Inquiry',
      chat_type: chatType,
    };
    if (syllabusTopicId) {
      payload.syllabus_topic_id = syllabusTopicId;
    }

    let { data, error } = await supabase
      .from('conversations')
      .insert(payload)
      .select()
      .single();

    if (error && /chat_type|syllabus_topic_id/i.test(error.message || '')) {
      const fallbackRes = await supabase
        .from('conversations')
        .insert({
          user_id: userId,
          title: payload.title,
          subject: payload.subject,
          topic: payload.topic,
        })
        .select()
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) throw error;
    return data;
  },

  /**
   * Save a user or assistant message to Supabase.
   */
  async saveMessage({ conversationId, senderId = null, role, content, cards = [], keyInsight = null, metadata = {} }) {
    if (!conversationId || !content) return null;

    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: senderId,
          role,
          content,
          cards,
          key_insight: keyInsight,
          metadata,
        })
        .select()
        .single();

      if (error) throw error;

      // Update conversations.updated_at
      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversationId);

      return data;
    } catch (err) {
      console.error('Failed to save message to Supabase:', err);
      return null;
    }
  },

  /**
   * Toggle bookmark status of a conversation in Supabase.
   */
  async toggleBookmark(conversationId, currentStatus) {
    if (!conversationId) return;

    try {
      const { error } = await supabase
        .from('conversations')
        .update({ is_bookmarked: !currentStatus, updated_at: new Date().toISOString() })
        .eq('id', conversationId);

      if (error) throw error;
      return !currentStatus;
    } catch (err) {
      console.error('Failed to toggle bookmark in Supabase:', err);
      return currentStatus;
    }
  },

  /**
   * Save Thumbs Up / Down feedback on an explanation in Supabase.
   */
  async saveFeedback(messageId, feedback) {
    if (!messageId) return;

    try {
      const { error } = await supabase
        .from('messages')
        .update({ feedback })
        .eq('id', messageId);

      if (error) throw error;
    } catch (err) {
      console.error('Failed to save message feedback in Supabase:', err);
    }
  },

  /**
   * Fetch live topic mastery records for the student from Supabase.
   */
  async getTopicMastery(userId, subject = null) {
    if (!userId) return [];

    const runQuery = async (cols) => {
      let query = supabase
        .from('student_topic_mastery')
        .select(cols)
        .eq('user_id', userId)
        .order('mastery_percentage', { ascending: false });
      if (subject) {
        query = query.eq('subject', subject);
      }
      return await query;
    };

    try {
      let { data, error } = await runQuery(
        'id, subject, topic_name, mastery_percentage, status, next_review_at, syllabus_completed, conceptual_score, application_score, pyq_score'
      );
      if (error && /column|does not exist|PGRST204/i.test(error.message || '')) {
        const fallback = await runQuery(
          'id, subject, topic_name, mastery_percentage, status, next_review_at'
        );
        data = fallback.data;
        error = fallback.error;
      }
      if (error) throw error;

      return (data || []).map((d) => ({
        id: d.id,
        name: d.topic_name,
        mastery: d.mastery_percentage,
        status: d.status,
        nextReviewAt: d.next_review_at,
        syllabusCompleted: Boolean(d.syllabus_completed || d.mastery_percentage >= 70),
        conceptualScore: d.conceptual_score ?? null,
        applicationScore: d.application_score ?? null,
        pyqScore: d.pyq_score ?? null,
      }));
    } catch (err) {
      console.warn('Failed to load topic mastery from Supabase:', err);
      return [];
    }
  },
};

export default conversationService;
