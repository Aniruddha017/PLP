import csCurriculum from '../csSubjects.json';
import { YEAR_1_AND_2_CONTENT } from './year1And2';
import { YEAR_3_AND_4_CONTENT } from './year3And4';

const STATIC_CONTENT_BY_TOPIC = {
  ...YEAR_1_AND_2_CONTENT,
  ...YEAR_3_AND_4_CONTENT,
};

function findSubjectDescription(subjectName) {
  const lower = (subjectName || '').toLowerCase();
  for (const yr of csCurriculum) {
    for (const s of yr.subjects) {
      if (s.name.toLowerCase() === lower) return s.description;
    }
  }
  return '';
}

/**
 * Resolves structured study material for a topic with ZERO LLM API calls:
 * 1. Cached content from uploaded syllabus topic (Supabase JSONB)
 * 2. Curated static content from local curriculum library
 * 3. Clean structured fallback (for uncached syllabus topics or remaining topics)
 */
export function getTopicContent(subjectName, topicInput) {
  const topicObj = typeof topicInput === 'string' ? { topic_name: topicInput } : topicInput || {};
  const topicName = topicObj.topic_name || 'Topic Overview';

  // 1. Uploaded syllabus topic with cached content
  if (topicObj.cached_content && topicObj.cached_content.overview) {
    return {
      ...topicObj.cached_content,
      source: 'cached',
      needsGeneration: false,
    };
  }

  // 2. Built-in curated static content
  if (STATIC_CONTENT_BY_TOPIC[topicName]) {
    return {
      ...STATIC_CONTENT_BY_TOPIC[topicName],
      source: 'static',
      needsGeneration: false,
    };
  }

  // 3. Deterministic structured fallback (zero API calls)
  const subtopics = Array.isArray(topicObj.subtopics) ? topicObj.subtopics : [];
  const subjDesc = findSubjectDescription(subjectName);

  return {
    overview:
      `${topicName} is an essential topic in ${subjectName}.` +
      (subjDesc ? ` ${subjDesc}` : '') +
      (subtopics.length > 0
        ? ` Key focus areas include ${subtopics.join(', ')}.`
        : ' Review the core definitions, complexity bounds, and implementation trade-offs below.'),
    key_points:
      subtopics.length > 0
        ? subtopics.map((s) => `Master the concepts and exam patterns of: ${s}.`)
        : [
            `Understand core definitions, invariants, and real-world use cases of ${topicName}.`,
            'Compare time, space, or architectural trade-offs against alternative approaches.',
            'Work through standard boundary conditions and edge cases before attempting quizzes.',
          ],
    exam_pitfalls: [
      `Verify assumptions, edge cases, and asymptotic/system constraints before finalizing answers on ${topicName}.`,
    ],
    formulas: [],
    code_example: null,
    flashcards: [
      {
        front: `What is the main focus of ${topicName}?`,
        back:
          subtopics.length > 0
            ? subtopics.join(' • ')
            : `Core principles, analysis, and practical application within ${subjectName}.`,
      },
      {
        front: `Which subject includes ${topicName}?`,
        back: subjectName,
      },
    ],
    quiz: [
      {
        question: `When studying "${topicName}" in ${subjectName}, what should you verify first?`,
        options: [
          'Core definitions, constraints, and edge cases',
          'Skip fundamentals and memorize syntax only',
          'Ignore time/space or resource constraints',
          'None of the above',
        ],
        correct_index: 0,
        explanation: `Strong mastery of ${topicName} starts with invariants, constraints, and boundary cases.`,
      },
    ],
    source: topicObj.id ? 'uncached_syllabus' : 'fallback',
    needsGeneration: Boolean(topicObj.unit_id),
  };
}
