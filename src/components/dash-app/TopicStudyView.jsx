import { useState, useMemo, useRef, useEffect } from 'react';
import MarkdownRenderer from '../ui/MarkdownRenderer';
import { InputBar } from './InputBar';
import {
  BookOpen,
  Code,
  Lightning,
  Export,
  Sparkle,
  TrendUp,
  Stack,
  Lightbulb,
  ArrowRight,
  GraduationCap,
  CheckCircle,
} from '../icons';

const extractCodeBlocks = (messages = []) => {
  const blocks = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  messages.forEach((msg) => {
    if (msg.role !== 'assistant' || !msg.content) return;
    let match;
    while ((match = regex.exec(msg.content)) !== null) {
      blocks.push({
        lang: match[1] || 'code',
        code: match[2].trim(),
      });
    }
  });
  return blocks;
};

export const TopicStudyView = ({
  conversation,
  messages = [],
  isThinking = false,
  onSendMessage,
  onOpenQuiz,
  onExportPdf,
  siblingTopics = [],
  onSelectSiblingTopic,
  masteryPercentage = 0,
  onToggleComplete,
}) => {
  const [activeTab, setActiveTab] = useState('lesson'); // 'lesson' | 'formulas' | 'code'
  const bottomRef = useRef(null);

  useEffect(() => {
    if (activeTab === 'lesson') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isThinking, activeTab]);

  const formulaCards = useMemo(() => {
    const collected = [];
    messages.forEach((m) => {
      if (Array.isArray(m.cards)) {
        m.cards.forEach((c) => collected.push(c));
      }
    });
    return collected;
  }, [messages]);

  const codeBlocks = useMemo(() => extractCodeBlocks(messages), [messages]);

  const subjectName = conversation?.subject || 'Computer Science';
  const topicName = conversation?.topic || conversation?.title || 'Topic Study';

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white">
      {/* Studio Sub-Header & Tabs */}
      <div className="border-b border-zinc-200/80 bg-[#FAFAFA] px-4 sm:px-6 py-2.5 shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'lesson', label: 'Lesson & Tutor', icon: BookOpen },
            { id: 'formulas', label: `Formulas & Bounds (${formulaCards.length})`, icon: TrendUp },
            { id: 'code', label: `Code Lab (${codeBlocks.length})`, icon: Code },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-zinc-900 text-white shadow-2xs'
                    : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                }`}
              >
                <Icon size={14} weight={isActive ? 'bold' : 'regular'} />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenQuiz}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Lightning size={14} weight="bold" />
            <span>Quiz</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {onToggleComplete && (
            <button
              type="button"
              onClick={() => onToggleComplete(subjectName, topicName, masteryPercentage < 70)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-2xs transition-colors cursor-pointer ${
                masteryPercentage >= 70
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400 hover:text-zinc-900'
              }`}
            >
              <CheckCircle size={13} weight={masteryPercentage >= 70 ? 'fill' : 'regular'} />
              <span>{masteryPercentage >= 70 ? 'Completed' : 'Mark Complete'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onExportPdf?.({
                subjectName,
                topicName,
                conversationId: conversation?.id,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 hover:border-zinc-400 text-zinc-800 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <Export size={13} weight="bold" />
            <span>Export Topic PDF</span>
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Active Studio Tab */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 select-text">
            <div className="max-w-3xl mx-auto space-y-6">
              {/* Topic Banner */}
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-zinc-500">
                    <GraduationCap size={13} />
                    <span className="truncate">{subjectName}</span>
                  </div>
                  <h2 className="font-display font-bold text-lg text-zinc-900 truncate">
                    {topicName}
                  </h2>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Topic Mastery
                  </div>
                  <div className="font-mono font-bold text-sm text-zinc-900">
                    {masteryPercentage}%
                  </div>
                </div>
              </div>

              {/* TAB 1: LESSON & TUTOR */}
              {activeTab === 'lesson' && (
                <div className="space-y-6">
                  {messages.length === 0 && !isThinking && (
                    <div className="py-10 text-center space-y-3 rounded-2xl border border-dashed border-zinc-200 p-6">
                      <p className="text-xs text-zinc-500">
                        Ready to study <strong className="text-zinc-900">{topicName}</strong>. Ask a question below or generate a structured breakdown.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onSendMessage?.(
                            `Give me a structured university-level lesson on ${topicName} in ${subjectName} with key formulas, intuition, and an example.`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer"
                      >
                        <Sparkle size={13} weight="fill" />
                        <span>Generate Topic Lesson</span>
                      </button>
                    </div>
                  )}

                  {messages.map((msg) => {
                    if (msg.role === 'user') {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div className="max-w-[85%] rounded-2xl bg-zinc-900 text-white px-4 py-2.5 text-xs sm:text-[13px] leading-relaxed shadow-2xs">
                            {msg.content}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="space-y-3">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-zinc-900 text-white">
                            <Sparkle size={12} weight="fill" />
                          </span>
                          <span className="font-display font-bold text-xs text-zinc-900">
                            AI Tutor • Topic Guide
                          </span>
                        </div>

                        <div className="pl-0 sm:pl-8">
                          <MarkdownRenderer content={msg.content} />
                        </div>

                        {Array.isArray(msg.cards) && msg.cards.length > 0 && (
                          <div className="pl-0 sm:pl-8 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {msg.cards.map((card, cIdx) => {
                              const rawFormula = String(card.formula || card.formulaText || '').trim();
                              const hasDelimiters =
                                rawFormula.startsWith('$') ||
                                rawFormula.startsWith('\\(') ||
                                rawFormula.startsWith('\\[');
                              const formulaContent =
                                !hasDelimiters && /[\\^_{}]/.test(rawFormula)
                                  ? `$${rawFormula}$`
                                  : rawFormula;

                              return (
                                <div
                                  key={cIdx}
                                  className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs space-y-2"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-700">
                                      {cIdx === 0 ? <TrendUp size={14} weight="bold" /> : <Stack size={14} weight="bold" />}
                                    </span>
                                    <span className="font-semibold text-xs text-zinc-900">{card.title}</span>
                                  </div>
                                  {formulaContent && (
                                    <div className="rounded-xl border border-zinc-200/60 bg-zinc-50/80 px-3 py-2.5 text-center overflow-x-auto font-mono text-xs font-semibold text-zinc-900">
                                      <MarkdownRenderer content={formulaContent} />
                                    </div>
                                  )}
                                  {card.description && (
                                    <p className="text-[11px] leading-relaxed text-zinc-500">
                                      {card.description}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {msg.key_insight && (
                          <div className="ml-0 sm:ml-8 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-3.5">
                            <div className="flex items-center gap-2 mb-1">
                              <Lightbulb size={14} weight="bold" className="text-zinc-800" />
                              <span className="font-bold text-xs text-zinc-900">Key Insight</span>
                            </div>
                            <p className="text-xs text-zinc-700 leading-relaxed">{msg.key_insight}</p>
                          </div>
                        )}

                        {msg.follow_up_question && (
                          <button
                            type="button"
                            onClick={() => onSendMessage?.(msg.follow_up_question)}
                            className="ml-0 sm:ml-8 w-[calc(100%-2rem)] text-left p-3 rounded-xl border border-zinc-200/80 bg-white hover:bg-zinc-50 transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                          >
                            <span className="text-xs text-zinc-700 group-hover:text-zinc-900">
                              <strong className="text-zinc-900">Follow-up:</strong> {msg.follow_up_question}
                            </span>
                            <ArrowRight size={14} className="text-zinc-400 group-hover:text-zinc-900 shrink-0" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {isThinking && (
                    <div className="flex items-center gap-2 text-xs text-zinc-500 pl-8">
                      <span className="h-2 w-2 rounded-full bg-zinc-900 animate-pulse" />
                      <span>Preparing topic explanation...</span>
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>
              )}

              {/* TAB 2: FORMULAS & BOUNDS */}
              {activeTab === 'formulas' && (
                <div className="space-y-4">
                  {formulaCards.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-200 p-6 space-y-3">
                      <p className="text-xs text-zinc-500">
                        No formula cards extracted in this session yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('lesson');
                          onSendMessage?.(
                            `Summarize all key formulas, equations, and asymptotic bounds for ${topicName} in ${subjectName}.`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer"
                      >
                        <TrendUp size={13} weight="bold" />
                        <span>Generate Formula Sheet</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {formulaCards.map((card, idx) => {
                        const rawFormula = String(card.formula || card.formulaText || '').trim();
                        const hasDelimiters =
                          rawFormula.startsWith('$') ||
                          rawFormula.startsWith('\\(') ||
                          rawFormula.startsWith('\\[');
                        const formulaContent =
                          !hasDelimiters && /[\\^_{}]/.test(rawFormula) ? `$${rawFormula}$` : rawFormula;
                        return (
                          <div key={idx} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs space-y-2">
                            <div className="font-bold text-xs text-zinc-900">{card.title}</div>
                            {formulaContent && (
                              <div className="rounded-xl border border-zinc-200/70 bg-zinc-50 px-3 py-3 text-center overflow-x-auto">
                                <MarkdownRenderer content={formulaContent} />
                              </div>
                            )}
                            {card.description && (
                              <p className="text-[11px] text-zinc-500 leading-relaxed">{card.description}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: CODE LAB */}
              {activeTab === 'code' && (
                <div className="space-y-4">
                  {codeBlocks.length === 0 ? (
                    <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-200 p-6 space-y-3">
                      <p className="text-xs text-zinc-500">
                        No code implementations in this topic thread yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('lesson');
                          onSendMessage?.(
                            `Provide a clean, well-commented code implementation and dry run for ${topicName} in ${subjectName}.`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-black cursor-pointer"
                      >
                        <Code size={13} weight="bold" />
                        <span>Generate Code Implementation</span>
                      </button>
                    </div>
                  ) : (
                    codeBlocks.map((blk, idx) => (
                      <div key={idx} className="rounded-2xl border border-zinc-200 overflow-hidden bg-zinc-950">
                        <div className="px-4 py-2 bg-zinc-900 border-b border-zinc-800 text-[10.5px] font-mono uppercase tracking-wider text-zinc-400">
                          {blk.lang}
                        </div>
                        <pre className="p-4 text-xs font-mono text-zinc-100 overflow-x-auto leading-relaxed">
                          <code>{blk.code}</code>
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Persistent Topic Input Bar */}
          {activeTab === 'lesson' && (
            <InputBar
              onSendMessage={onSendMessage}
              disabled={isThinking}
              placeholder={`Ask a specific question on ${topicName}...`}
            />
          )}
        </div>

        {/* Right: Unit Outline Sidebar (Desktop) */}
        {siblingTopics.length > 0 && (
          <aside className="hidden lg:flex w-64 shrink-0 border-l border-zinc-200/80 bg-[#FAFAFA] flex-col p-4 overflow-y-auto">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400 mb-3">
              Subject / Unit Outline
            </div>
            <div className="space-y-1 flex-1">
              {siblingTopics.map((t, idx) => {
                const name = typeof t === 'string' ? t : t.topic_name;
                const isCurrent = name === topicName;
                return (
                  <button
                    key={name + idx}
                    type="button"
                    onClick={() => !isCurrent && onSelectSiblingTopic?.(subjectName, name)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center gap-2 ${
                      isCurrent
                        ? 'bg-zinc-900 text-white font-semibold'
                        : 'text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900'
                    }`}
                  >
                    <span className="text-[10px] font-mono opacity-60">{idx + 1}.</span>
                    <span className="truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default TopicStudyView;
