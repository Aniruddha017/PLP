import { useState, useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { ChatView } from './ChatView';
import { TopicStudyView } from './TopicStudyView';
import { InputBar } from './InputBar';
import { StudyPlanModal } from './StudyPlanModal';
import { RoadmapModal } from './RoadmapModal';
import { QuizModal } from './QuizModal';
import { ProfileModal } from './ProfileModal';
import { SubjectsView } from './SubjectsView';
import { ProgressView } from './ProgressView';
import { DocLearningView } from './DocLearningView';
import { TimetableView } from './TimetableView';
import { HomeView } from './HomeView';
import { conversationService } from '../../services/conversationService';
import { chatbotService } from '../../services/chatbotService';
import { markTopicCompletedInMastery } from '../../services/homeDashboardService';
import csCurriculum from '../../data/csSubjects.json';

const NAV_PATH_MAP = {
  home: '/app',
  chat: '/app/chat',
  timetable: '/app/timetable',
  'doc-learning': '/app/doc-learning',
  subjects: '/app/subjects',
  progress: '/app/progress',
};

function makeClientId(prefix) {
  return `${prefix}-${Date.now()}`;
}

function resolveDashNavFromLocation() {
  if (typeof window === 'undefined') return 'home';
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const sub = pathname.startsWith('/app/') ? pathname.slice(5) : '';
  if (sub && sub !== 'home' && Object.prototype.hasOwnProperty.call(NAV_PATH_MAP, sub)) {
    return sub;
  }
  return 'home';
}

export const DashApp = ({ onSignOut }) => {
  const { user, signOut } = useAuth();
  const handleSignOut = onSignOut || signOut;

  const [conversations, setConversations] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [activeNav, setActiveNav] = useState(resolveDashNavFromLocation);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [studyPlanOpen, setStudyPlanOpen] = useState(false);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [checkpointQuizConfig, setCheckpointQuizConfig] = useState(null);
  const [journeyRefreshKey, setJourneyRefreshKey] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  const [customSyllabi, setCustomSyllabi] = useState([]);
  const [subjectsSearch, setSubjectsSearch] = useState('');
  const [topicMasteryList, setTopicMasteryList] = useState([]);

  // Per-conversation message storage: { [chatId]: [ { id, role, content, created_at, cards, key_insight, feedback } ] }
  const [messagesByChat, setMessagesByChat] = useState({});
  const [isThinking, setIsThinking] = useState(false);

  const userId = user?.id;

  // 1. Fetch user's conversations from Supabase
  useEffect(() => {
    if (!userId) return;

    let isCancelled = false;

    const fetchConvs = async () => {
      try {
        const data = await conversationService.getUserConversations(userId);
        if (isCancelled) return;

        if (data && data.length > 0) {
          setConversations(data);
          const savedChatId =
            typeof window !== 'undefined' ? localStorage.getItem(`plp_active_chat_${userId}`) : null;
          setActiveChatId((prev) => {
            if (prev && data.some((c) => c.id === prev)) return prev;
            if (savedChatId && data.some((c) => c.id === savedChatId)) return savedChatId;
            return data[0].id;
          });
        } else {
          setConversations([]);
          setActiveChatId(null);
        }
      } catch (err) {
        console.warn('Failed to load conversations from database:', err);
      }
    };

    fetchConvs();

    return () => {
      isCancelled = true;
    };
  }, [userId]);

  // 2. Load message history when selecting a conversation
  useEffect(() => {
    if (!activeChatId || !userId) return;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activeChatId);
    if (!isUuid) return;

    let isCancelled = false;

    const fetchHistory = async () => {
      try {
        const msgs = await conversationService.getMessages(activeChatId);
        if (isCancelled) return;

        setMessagesByChat((prev) => ({
          ...prev,
          [activeChatId]: msgs || [],
        }));
      } catch (err) {
        console.warn('Failed to fetch messages for thread:', err);
      }
    };

    fetchHistory();

    return () => {
      isCancelled = true;
    };
  }, [activeChatId, userId]);

  // Current active conversation and messages
  const currentChat = conversations.find((c) => c.id === activeChatId) || null;
  const currentMessages = activeChatId ? messagesByChat[activeChatId] || [] : [];

  const handleSendMessage = async (text, overrideChatId = null) => {
    if (!text || !text.trim()) return;

    let chatId = overrideChatId || activeChatId;

    // If no active conversation exists yet, automatically create one in Supabase
    if (!chatId && userId) {
      try {
        const derivedTitle = text.length > 35 ? text.slice(0, 32).trim() + '...' : text.trim();
        const newConv = await conversationService.createConversation(userId, {
          title: derivedTitle || 'General Doubt',
          subject: 'General',
          topic: derivedTitle || 'General Doubt',
          chatType: 'general',
        });
        if (newConv) {
          chatId = newConv.id;
          setConversations((prev) => [newConv, ...prev]);
          setActiveChatId(chatId);
        }
      } catch (err) {
        console.error('Failed to create new conversation:', err);
      }
    }

    const timeStr = new Date().toISOString();
    const tempId = makeClientId('temp');
    const userMsg = {
      id: tempId,
      role: 'user',
      content: text,
      created_at: timeStr,
    };

    // Optimistically update UI
    if (chatId) {
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: [...(prev[chatId] || []), userMsg],
      }));
    }

    setIsThinking(true);

    const isUuid = chatId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chatId);

    // Persist user message to Supabase
    if (userId && isUuid) {
      await conversationService.saveMessage({
        conversationId: chatId,
        senderId: userId,
        role: 'user',
        content: text,
      });
    }

    // 1. Send request to the Python FastAPI microservice
    try {
      const apiResponse = await chatbotService.sendMessage({
        conversationId: isUuid ? chatId : null,
        message: text,
      });

      if (apiResponse?.message) {
        const tutorMsg = {
          id: makeClientId('resp'),
          role: 'assistant',
          content: apiResponse.message,
          cards: apiResponse.cards || [],
          key_insight: apiResponse.key_insight || null,
          follow_up_question: apiResponse.follow_up_question || null,
          created_at: new Date().toISOString(),
        };

        if (chatId) {
          setMessagesByChat((prev) => ({
            ...prev,
            [chatId]: [...(prev[chatId] || []), tutorMsg],
          }));
        }
        setIsThinking(false);
        return;
      }
    } catch (microserviceErr) {
      console.warn('Microservice unavailable or offline:', microserviceErr.message);
    }

    // 2. Intelligent Socratic Fallback if microservice server is offline
    const fallbackText =
      "I'm your AI Tutor. To generate live curriculum-aligned insights, please start the Python AI microservice (`uvicorn app.main:app --port 8000`). In the meantime, I'm ready to discuss any academic topic, formula, or concept you'd like to explore!";
    const tutorMsg = {
      id: makeClientId('resp'),
      role: 'assistant',
      content: fallbackText,
      created_at: new Date().toISOString(),
    };

    if (chatId) {
      setMessagesByChat((prev) => ({
        ...prev,
        [chatId]: [...(prev[chatId] || []), tutorMsg],
      }));
    }
    setIsThinking(false);
  };

  // 1b. Fetch topic mastery records for live completion status
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    conversationService.getTopicMastery(userId).then((list) => {
      if (!cancelled) setTopicMasteryList(list || []);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleNewChat = async (initialDoubtText = null) => {
    if (!userId) return;
    navigateNav('chat');

    try {
      const generalCount = conversations.filter(
        (c) =>
          c.chat_type !== 'subject_topic' &&
          (!c.subject || c.subject === 'General Study' || c.subject === 'General')
      ).length;
      const derivedTitle =
        typeof initialDoubtText === 'string' && initialDoubtText.trim()
          ? initialDoubtText.trim().length > 35
            ? initialDoubtText.trim().slice(0, 32).trim() + '...'
            : initialDoubtText.trim()
          : `General Doubt #${generalCount + 1}`;
      const newConv = await conversationService.createConversation(userId, {
        title: derivedTitle,
        subject: 'General',
        topic: 'General Doubt',
        chatType: 'general',
      });

      if (newConv) {
        setConversations((prev) => [newConv, ...prev]);
        setActiveChatId(newConv.id);
        setMessagesByChat((prev) => ({
          ...prev,
          [newConv.id]: [],
        }));
        if (typeof initialDoubtText === 'string' && initialDoubtText.trim()) {
          handleSendMessage(initialDoubtText.trim(), newConv.id);
        }
      }
    } catch (err) {
      console.warn('Could not create new chat in database:', err);
    }
  };

  const handleToggleBookmark = async () => {
    if (!currentChat?.id) return;
    const newStatus = !currentChat.is_bookmarked;
    setConversations((prev) =>
      prev.map((c) => (c.id === currentChat.id ? { ...c, is_bookmarked: newStatus } : c))
    );

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentChat.id);
    if (userId && isUuid) {
      await conversationService.toggleBookmark(currentChat.id, currentChat.is_bookmarked);
    }
  };

  const handleSelectTopic = async (subject, topic, meta = {}) => {
    if (!userId) return;

    // Reuse existing topic studio session instead of creating duplicate chats & LLM calls
    const existing = conversations.find(
      (c) =>
        isTopicStudioChat(c) &&
        (c.subject || '').toLowerCase() === (subject || '').toLowerCase() &&
        (c.topic || c.title || '').toLowerCase() === (topic || '').toLowerCase()
    );
    if (existing) {
      setActiveChatId(existing.id);
      navigateNav('chat');
      return;
    }

    try {
      const newConv = await conversationService.createConversation(userId, {
        title: topic,
        subject: subject,
        topic: topic,
        chatType: 'subject_topic',
        syllabusTopicId: meta.syllabusTopicId || null,
      });

      if (newConv) {
        setConversations((prev) => [newConv, ...prev]);
        setActiveChatId(newConv.id);
        navigateNav('chat');
        setMessagesByChat((prev) => ({
          ...prev,
          [newConv.id]: [],
        }));
        // Auto-request Socratic intro for the selected curriculum topic in the newly created chat
        handleSendMessage(
          `Can you explain the core concepts and fundamental principles of ${topic} in ${subject}? Please include any key formulas or asymptotic bounds and a concise takeaway.`,
          newConv.id
        );
      }
    } catch (err) {
      console.warn('Could not launch curriculum topic conversation:', err);
      navigateNav('chat');
    }
  };

  // Opt-in tutor question from CourseView's slide-over drawer (reuses existing thread; stays inside Subjects)
  const handleAskTutorInCourse = async (subjectName, topicName, questionText, meta = {}) => {
    if (!userId || !questionText?.trim()) return;

    const existing = conversations.find(
      (c) =>
        isTopicStudioChat(c) &&
        (c.subject || '').toLowerCase() === (subjectName || '').toLowerCase() &&
        (c.topic || c.title || '').toLowerCase() === (topicName || '').toLowerCase()
    );

    if (existing) {
      setActiveChatId(existing.id);
      await handleSendMessage(questionText.trim(), existing.id);
      return;
    }

    try {
      const newConv = await conversationService.createConversation(userId, {
        title: topicName,
        subject: subjectName,
        topic: topicName,
        chatType: 'subject_topic',
        syllabusTopicId: meta.syllabusTopicId || null,
      });

      if (newConv) {
        setConversations((prev) => [newConv, ...prev]);
        setActiveChatId(newConv.id);
        setMessagesByChat((prev) => ({
          ...prev,
          [newConv.id]: [],
        }));
        await handleSendMessage(questionText.trim(), newConv.id);
      }
    } catch (err) {
      console.warn('Failed to ask opt-in tutor inside course:', err);
    }
  };

  // Resolve sibling topics for TopicStudyView outline
  const getSiblingTopicsForChat = (chat) => {
    if (!chat?.subject) return [];
    const customMatch = customSyllabi.find((s) => s.subject_name === chat.subject);
    if (customMatch?.units?.length) {
      return customMatch.units.flatMap((u) => u.topics || []);
    }
    for (const yr of csCurriculum) {
      const subj = yr.subjects.find((s) => s.name === chat.subject);
      if (subj) return subj.topics || [];
    }
    return [];
  };

  const isTopicStudioChat = (chat) =>
    Boolean(
      chat &&
      (chat.chat_type === 'subject_topic' ||
        (chat.subject && chat.subject !== 'General Study' && chat.subject !== 'General'))
    );

  const navigateNav = (navId) => {
    const targetNav = Object.prototype.hasOwnProperty.call(NAV_PATH_MAP, navId) ? navId : 'home';
    setActiveNav(targetNav);
    if (typeof window !== 'undefined') {
      const targetPath = NAV_PATH_MAP[targetNav];
      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (currentPath !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      setActiveNav(resolveDashNavFromLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (userId && activeChatId && typeof window !== 'undefined') {
      localStorage.setItem(`plp_active_chat_${userId}`, activeChatId);
    }
  }, [userId, activeChatId]);

  const handleToggleTopicComplete = async (subjectName, topicName, markCompleted) => {
    if (!userId) return;
    setTopicMasteryList((prev) => {
      const exists = prev.some(
        (m) => m.name?.toLowerCase() === topicName.toLowerCase()
      );
      if (exists) {
        return prev.map((m) =>
          m.name?.toLowerCase() === topicName.toLowerCase()
            ? { ...m, syllabusCompleted: Boolean(markCompleted) }
            : m
        );
      }
      return [
        ...prev,
        {
          id: `temp-${Date.now()}`,
          name: topicName,
          mastery: 0,
          syllabusCompleted: Boolean(markCompleted),
          status: 'Up Next',
        },
      ];
    });
    await markTopicCompletedInMastery(userId, subjectName, topicName, markCompleted);
    setJourneyRefreshKey((k) => k + 1);
  };

  const currentTopicMastery = (() => {
    if (!currentChat) return 0;
    const tName = (currentChat.topic || currentChat.title || '').toLowerCase();
    const found = topicMasteryList.find((m) => m.name?.toLowerCase() === tName);
    return found?.mastery ?? 0;
  })();

  const handleNavChange = (navId) => {
    if (navId === 'practice') {
      setQuizOpen(true);
      return;
    }
    if (navId === 'subjects') {
      setSubjectsSearch('');
    }
    navigateNav(navId);
  };

  return (
    <div className="dash-light-selection h-screen w-screen bg-white text-zinc-800 flex overflow-hidden font-sans select-none relative">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex h-full shrink-0">
        <Sidebar
          activeChatId={activeNav === 'chat' ? activeChatId : null}
          conversations={conversations}
          onSelectChat={(id) => {
            setActiveChatId(id);
            navigateNav('chat');
          }}
          onNewChat={() => {
            handleNewChat();
          }}
          activeNav={activeNav}
          onNavChange={handleNavChange}
          onSignOut={handleSignOut}
          onOpenProfile={() => setProfileOpen(true)}
        />
      </div>

      {/* Mobile Slide-over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          {/* Drawer */}
          <div className="relative w-72 max-w-[80vw] bg-[#FAFAFA] h-full shadow-2xl z-10 flex flex-col">
            <Sidebar
              activeChatId={activeNav === 'chat' ? activeChatId : null}
              conversations={conversations}
              onSelectChat={(id) => {
                setActiveChatId(id);
                navigateNav('chat');
              }}
              onNewChat={() => {
                handleNewChat();
              }}
              activeNav={activeNav}
              onNavChange={handleNavChange}
              onSignOut={handleSignOut}
              onCloseMobile={() => setMobileMenuOpen(false)}
              onOpenProfile={() => {
                setMobileMenuOpen(false);
                setProfileOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-full bg-white overflow-hidden min-w-0">
        {activeNav === 'home' ? (
          <HomeView
            conversations={conversations}
            onQuickDoubt={(text) => handleNewChat(text)}
            onResumeChat={(chatId) => {
              setActiveChatId(chatId);
              navigateNav('chat');
            }}
            onStartTopic={(subject, topic, meta) => handleSelectTopic(subject, topic, meta)}
            onOpenSubjects={(courseSearch = '') => {
              setSubjectsSearch(typeof courseSearch === 'string' ? courseSearch : '');
              navigateNav('subjects');
            }}
            onOpenTimetable={() => navigateNav('timetable')}
            onOpenProgress={() => navigateNav('progress')}
            onOpenCheckpointQuiz={(cfg) => {
              setCheckpointQuizConfig(cfg);
              setQuizOpen(true);
            }}
            dailyRefreshKey={journeyRefreshKey}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />
        ) : activeNav === 'subjects' ? (
          <SubjectsView
            key={subjectsSearch || 'default'}
            initialSearch={subjectsSearch}
            onSyllabiUpdated={setCustomSyllabi}
            topicMasteryList={topicMasteryList}
            conversations={conversations}
            messagesByChat={messagesByChat}
            isThinking={isThinking}
            onToggleTopicComplete={handleToggleTopicComplete}
            onAskTutorInCourse={handleAskTutorInCourse}
          />
        ) : activeNav === 'progress' ? (
          <ProgressView
            refreshTrigger={journeyRefreshKey}
            onStartCheckpointAssessment={(cfg) => {
              setCheckpointQuizConfig(cfg);
              setQuizOpen(true);
            }}
            onStudyCheckpointTopic={(subject) => {
              setSubjectsSearch(subject || '');
              navigateNav('subjects');
            }}
            onStartChat={(subject, topicName) => {
              handleSelectTopic(subject, topicName);
            }}
          />
        ) : activeNav === 'doc-learning' ? (
          <DocLearningView />
        ) : activeNav === 'timetable' ? (
          <TimetableView
            onStartChat={(subject, topic) => handleSelectTopic(subject, topic)}
            onOpenQuiz={() => {
              setQuizOpen(true);
            }}
            onOpenProfile={() => setProfileOpen(true)}
          />
        ) : (
          <>
            {/* Header */}
            <Header
              subject={currentChat?.subject || 'AI Tutor'}
              topic={currentChat?.topic || currentChat?.title || 'Interactive Session'}
              isBookmarked={currentChat?.is_bookmarked ?? false}
              onToggleBookmark={handleToggleBookmark}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onOpenStudyPlan={() => setStudyPlanOpen(true)}
              onOpenRoadmap={() => setRoadmapOpen(true)}
              onOpenQuiz={() => setQuizOpen(true)}
            />

            {/* Interactive Chat / Topic Studio Workbench */}
            {isTopicStudioChat(currentChat) ? (
              <TopicStudyView
                conversation={currentChat}
                messages={currentMessages}
                isThinking={isThinking}
                onSendMessage={handleSendMessage}
                onOpenQuiz={() => setQuizOpen(true)}
                siblingTopics={getSiblingTopicsForChat(currentChat)}
                onSelectSiblingTopic={(subj, top) => handleSelectTopic(subj, top)}
                masteryPercentage={currentTopicMastery}
                onToggleComplete={handleToggleTopicComplete}
              />
            ) : (
              <>
                <ChatView
                  conversation={currentChat}
                  messages={currentMessages}
                  isThinking={isThinking}
                  onSendMessage={handleSendMessage}
                />

                {/* Bottom Follow-Up Question Bar */}
                <InputBar
                  onSendMessage={handleSendMessage}
                  disabled={isThinking}
                />
              </>
            )}
          </>
        )}
      </div>

      {/* Adaptive Study Plan Modal */}
      <StudyPlanModal
        isOpen={studyPlanOpen}
        onClose={() => setStudyPlanOpen(false)}
        currentTopic={currentChat?.topic || 'Curriculum Overview'}
      />

      {/* AI Personalized Learning Roadmap Modal */}
      <RoadmapModal
        isOpen={roadmapOpen}
        onClose={() => setRoadmapOpen(false)}
        subject={currentChat?.subject || 'Computer Science'}
        topic={currentChat?.topic || currentChat?.title || 'General Inquiry'}
        conversationId={currentChat?.id}
        onSelectPracticeProblem={(problem) =>
          handleSendMessage(`Can you walk me through solving this practice problem step-by-step: "${problem}"?`)
        }
      />

      {/* Adaptive Practice & Checkpoint Quiz Modal */}
      <QuizModal
        isOpen={quizOpen}
        onClose={() => {
          setQuizOpen(false);
          setCheckpointQuizConfig(null);
        }}
        subject={checkpointQuizConfig?.subject || currentChat?.subject || 'Computer Science'}
        topic={checkpointQuizConfig?.topicName || currentChat?.topic || currentChat?.title || 'General Inquiry'}
        conversationId={checkpointQuizConfig ? null : currentChat?.id}
        checkpointConfig={checkpointQuizConfig}
        onAskTutor={(questionText) =>
          checkpointQuizConfig || activeNav !== 'chat'
            ? handleNewChat(questionText)
            : handleSendMessage(questionText)
        }
        onAssessmentComplete={() => {
          setJourneyRefreshKey((k) => k + 1);
          if (userId) {
            conversationService.getTopicMastery(userId).then(setTopicMasteryList);
          }
        }}
      />

      {/* Student Profile & Learning Preferences Management Modal */}
      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        onRetakeOnboarding={() => {
          setProfileOpen(false);
          window.location.href = '/onboarding';
        }}
      />
    </div>
  );
};

export const LearningConsoleApp = DashApp;
export default DashApp;
