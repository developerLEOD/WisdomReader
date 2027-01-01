import React, { useState, useEffect } from 'react';
import { BookAnalysis, ChatMessage, ExplanationLevel } from '../types/book';
import { Send, MessageSquare, Sparkles, Loader2, BookOpen, Quote, Trash2 } from 'lucide-react';
import { ExplanationLevelSelector } from './ExplanationLevelSelector';
import { useLanguage } from '../context/LanguageContext';
import { fetchWithRetry } from '../utils/fetchWithRetry';

interface AskWisdomChatProps {
  book: BookAnalysis;
}

export const AskWisdomChat: React.FC<AskWisdomChatProps> = ({ book }) => {
  const { isUrdu, t } = useLanguage();
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    setMessages([
      {
        id: 'welcome',
        sender: 'assistant',
        text: isUrdu
          ? `خوش آمدید۔ میں کتاب **"${book.title}"** (از ${book.author}) کے مطالعے میں آپ کا معاون ہوں۔ آپ مجھ سے ابواب، مفکرین، اہم تصورات یا متنی حوالوں کے متعلق کوئی بھی سوال پوچھ سکتے ہیں۔`
          : `Greetings. I am your Wisdom Assistant for **"${book.title}"** by ${book.author}. You can ask me any specific question about chapters, character/scholar arguments, core concepts, or textual citations.`,
        timestamp: Date.now()
      }
    ]);
  }, [book, isUrdu]);

  const [inputQuestion, setInputQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [chatLevel, setChatLevel] = useState<ExplanationLevel>(book.explanationLevel || 2);

  const suggestedQuestions = isUrdu ? [
    `"${book.title}" کا بنیادی فلسفیانہ مقالہ کیا ہے؟`,
    `پہلے باب کے کلیدی دلائل کا خلاصہ پیش کریں۔`,
    `اس کتاب کے سب سے مشہور اقتباسات اور ان کا سیاق و سباق کیا ہے؟`,
    `یہ متن کلاسیکی اخلاقیات سے کس طرح ہم آہنگ ہے؟`
  ] : [
    `What is the central thesis of "${book.title}"?`,
    `Summarize the main argument in Chapter 1.`,
    `What are the most famous quotes and their context?`,
    `How does this text relate to classical ethics?`
  ];

  const handleSend = async (questionText?: string) => {
    const q = questionText || inputQuestion;
    if (!q.trim() || isLoading) return;

    const userMsg: ChatMessage = {
      id: 'user-' + Date.now(),
      sender: 'user',
      text: q,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, userMsg]);
    setInputQuestion('');
    setIsLoading(true);

    try {
      const response = await fetchWithRetry('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookContext: book,
          userQuestion: q,
          explanationLevel: chatLevel,
          messages: messages.slice(-6)
        })
      });

      const rawText = await response.text();
      let data: any = null;
      try {
        data = JSON.parse(rawText);
      } catch (e) {
        console.error('Non-JSON chat response received:', rawText.slice(0, 300));
      }

      if (!response.ok || !data) {
        throw new Error(data?.error || `Server chat error (${response.status}).`);
      }

      const assistantMsg: ChatMessage = {
        id: 'assistant-' + Date.now(),
        sender: 'assistant',
        text: data.answer,
        citations: data.citations || [],
        timestamp: Date.now()
      };

      setMessages(prev => [...prev, assistantMsg]);
    } catch (err: any) {
      console.error('Chat error:', err);
      setMessages(prev => [
        ...prev,
        {
          id: 'error-' + Date.now(),
          sender: 'assistant',
          text: err?.message || 'I encountered an issue searching the manuscript. Please try rephrasing your question.',
          timestamp: Date.now()
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const clearHistory = () => {
    setMessages([
      {
        id: 'welcome-reset',
        sender: 'assistant',
        text: `Chat history cleared. What else would you like to explore in **"${book.title}"**?`,
        timestamp: Date.now()
      }
    ]);
  };

  return (
    <div className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-2xl flex flex-col h-[calc(100dvh-210px)] min-h-[440px] max-h-[650px] overflow-hidden">
      {/* Top Header */}
      <div className={`px-3.5 sm:px-6 py-3 sm:py-4 bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3 sm:gap-4 ${isUrdu ? 'font-urdu' : ''}`}>
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-black dark:bg-white text-white dark:text-black flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-sm sm:text-base text-black dark:text-white truncate">
              {t.chatTitle}
            </h3>
            <p className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400 truncate">
              {isUrdu ? `کتاب "${book.title}" پر مبنی باہمی سوال و جواب` : `Interactive Q&A grounded in "${book.title}"`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <div className="flex items-center gap-2">
            <span className="text-xs text-neutral-500 dark:text-neutral-400 hidden sm:inline font-medium">
              {isUrdu ? 'گہرائی:' : 'Depth:'}
            </span>
            <ExplanationLevelSelector
              selectedLevel={chatLevel}
              onChange={setChatLevel}
              compact={true}
            />
          </div>

          <button
            onClick={clearHistory}
            className="min-h-[34px] text-xs text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors shrink-0 cursor-pointer"
            title="Clear chat history"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear Chat</span>
          </button>
        </div>
      </div>

      {/* Suggested Prompts */}
      <div className="px-3.5 sm:px-6 py-2.5 bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 overflow-x-auto scrollbar-none touch-pan-x">
        <span className="text-[11px] font-medium text-black dark:text-white uppercase tracking-wider shrink-0 flex items-center gap-1">
          <Sparkles className="w-3 h-3" /> Prompts:
        </span>
        {suggestedQuestions.map((q, idx) => (
          <button
            key={idx}
            onClick={() => handleSend(q)}
            disabled={isLoading}
            className={`min-h-[32px] text-xs text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white bg-white dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${isUrdu ? 'font-urdu' : ''}`}
          >
            {q}
          </button>
        ))}
      </div>

      {/* Message List */}
      <div className="flex-1 p-3.5 sm:p-6 overflow-y-auto space-y-4">
        {messages.map(msg => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.sender === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`max-w-[85%] rounded-2xl p-4 text-xs leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-black dark:bg-white text-white dark:text-black rounded-tr-none'
                  : 'bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-black dark:text-white rounded-tl-none'
              } ${isUrdu ? 'font-urdu' : ''}`}
            >
              <div className="whitespace-pre-wrap space-y-2">
                {msg.text}
              </div>

              {/* Citation Cards */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-600 dark:text-neutral-400 flex items-center gap-1">
                    <Quote className="w-3 h-3" /> {isUrdu ? 'متعلقہ اقتباس' : 'Relevant Citation'}
                  </span>
                  {msg.citations.map((cite, i) => (
                    <div key={i} className="bg-white dark:bg-black border border-neutral-200 dark:border-neutral-800 rounded-lg p-2.5 text-[11px] text-neutral-800 dark:text-neutral-200">
                      <span className="font-semibold text-black dark:text-white block mb-0.5">
                        {cite.chapter}
                      </span>
                      <p className="italic">
                        "{cite.excerpt}"
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <span className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-1 px-1">
              {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-950 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 w-fit">
            <Loader2 className="w-4 h-4 animate-spin text-black dark:text-white" />
            <span>{isUrdu ? 'مسودے کی تلاشی اور فکری جواب تیار کیا جا رہا ہے...' : 'Searching manuscript and compiling answer...'}</span>
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={e => {
          e.preventDefault();
          handleSend();
        }}
        className={`p-3 sm:p-4 bg-white dark:bg-black border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2 sm:gap-3 ${isUrdu ? 'font-urdu' : ''}`}
      >
        <input
          type="text"
          value={inputQuestion}
          onChange={e => setInputQuestion(e.target.value)}
          placeholder={isUrdu ? `کتاب "${book.title}" کے متعلق کچھ بھی پوچھیں...` : `Ask anything about "${book.title}"...`}
          disabled={isLoading}
          className="min-h-[42px] flex-1 min-w-0 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 sm:px-4 py-2 text-xs text-black dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:border-black dark:focus:border-white"
        />
        <button
          type="submit"
          disabled={!inputQuestion.trim() || isLoading}
          className="min-h-[42px] px-3.5 sm:px-4 py-2 text-xs font-medium text-white dark:text-black bg-black dark:bg-white hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <Send className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
          <span>{t.btnSend}</span>
        </button>
      </form>
    </div>
  );
};
