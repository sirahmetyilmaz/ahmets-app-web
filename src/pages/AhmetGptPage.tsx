import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../authContext';
import { collapseBuiltInSpecialDaysForList, resolveBuiltInSpecialDaysForYears } from '../builtInSpecialDays';
import { auth, firebaseEnabled } from '../firebase';
import type { SyncStorageKey } from '../syncKeys';
import {
  tools, ToolIcon, WORKER_BASE_URL, OPENROUTER_MODEL, DEEPL_TRANSLATE_URL, AI_CHAT_API_URL, WEATHER_API_URL, GOOGLE_CALENDAR_API_URL,
  TURKISH_HOLIDAYS_CALENDAR_ID, OMDB_API_URL, CARD_RATES_API_URL, CHATS_STORAGE_KEY, CURRENT_CHAT_ID_KEY, LEARNED_WORDS_KEY, RECENT_SEARCHES_KEY, NOTES_ARRAY_KEY,
  NOTES_TRASH_KEY, NOTES_DRAFT_KEY, HOME_DRAFT_KEY, CALENDAR_DRAFT_KEY, SINEMA_DRAFT_KEY, KITAPLIK_DRAFT_KEY, CREDIT_CARD_MIN_DRAFT_KEY, CREDIT_CARD_DELAY_DRAFT_KEY,
  CASH_ADVANCE_DRAFT_KEY, NOTES_TRASH_RETENTION_MS, HIDDEN_ROLE_PROMPT, GOAL_KEY, WEEKLY_CHECKLIST_KEY, COUNTDOWNS_ARRAY_KEY, CUSTOM_EVENTS_KEY, FIXED_ANNUAL_EVENTS_KEY,
  ORTALAMA_VIZE_YUZDE_KEY, ORTALAMA_FINAL_YUZDE_KEY, ORTALAMA_PASSING_AVERAGE_KEY, ORTALAMA_MIN_FINAL_GRADE_KEY, TTS_TEXT_KEY, TTS_SETTINGS_KEY, CEKILIS_STATE_KEY, SINEMA_LIST_KEY,
  KITAPLIK_BOOKS_KEY, METIN_ANALIZ_TEXT_KEY, WEATHER_CITY_KEY, WEATHER_DISTRICT_KEY, WEATHER_NEIGHBORHOOD_KEY, HOME_USER_NAME_KEY, DEFAULT_CREDIT_CARD_RATES, loadJson,
  saveJson, getFixedEventTypeLabel, getFixedEventDisplayTitle, getFixedEventQuickLookTitle, getNextFixedAnnualEventDate, getSourceChipClassName, getFixedEventChipClassName, getSourceChipLabel,
  getTurkishPossessiveName, normalizeNote, loadNoteDraft, getTodayDateKey, downloadTextFile, copyText, chunkSpeechText, normalizeUrl,
  normalizeBookSuggestionToken, dedupeBookSuggestions, fetchWithWorkerAuth, normalizeCinemaStatus, normalizeCinemaCategory, formatMinutesLabel, normalizeDurationByCategory, formatTimestamp,
  normalizeCinemaItem, nextCinemaStatus, normalizeBookStatus, inferDatesByBookStatus, normalizeBook, getNextBookStatus, parseDurationToMinutes, getGreetingByHour,
  getSeasonInfo, getOutfitSuggestion, formatHourMinuteInput, isValidHourMinute, toMinuteValue, formatDateTurkish, formatDateRangeTurkish, formatDateTimeTurkish,
  getDailyStableIndex, pickDailyStableItem, normalizeLocationText, buildLocationLabel, mapFirebaseAuthError, fetchCreditCardRates
} from '../app/shared';
import type {
  ToolDefinition, IconName, TranslationDirection, LearnedWordItem, RecentSearchItem, ApiHistoryItem, AhmetMessage, ChatSession,
  NoteItem, DeletedNoteItem, GoalItem, WeeklyChecklistItem, CountdownItem, CustomEvent, FixedAnnualEvent, CekilisPersistedState,
  CinemaDrawType, FilmLengthFilter, TtsPersistedSettings, CinemaItem, BookItem, BookCoverSuggestion, HomeWeather, HomeHourlyForecastItem,
  UpcomingMonthlyEvent, CreditCardRates
} from '../app/shared';

export function AhmetGptPage() {
  const [chats, setChats] = useState<Record<string, ChatSession>>(() => loadJson<Record<string, ChatSession>>(CHATS_STORAGE_KEY, {}));
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => localStorage.getItem(CURRENT_CHAT_ID_KEY));
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (Object.keys(chats).length === 0) {
      const id = `chat-${Date.now()}`;
      const firstChat: ChatSession = { id, name: 'Yeni Sohbet', messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
      setChats({ [id]: firstChat });
      setCurrentChatId(id);
    }
  }, [chats]);

  useEffect(() => {
    if (Object.keys(chats).length > 0) {
      saveJson(CHATS_STORAGE_KEY, chats);
    }
  }, [chats]);

  useEffect(() => {
    if (currentChatId) {
      localStorage.setItem(CURRENT_CHAT_ID_KEY, currentChatId);
    }
  }, [currentChatId]);

  useEffect(() => {
    const node = messagesRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [currentChatId, isLoading, chats]);

  const currentChat = currentChatId ? chats[currentChatId] : null;

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || !currentChatId) return;
    if (!AI_CHAT_API_URL) {
      setError('AhmetGPT bu yayında kapalı. Güvenli kullanım için backend endpoint tanımlanmalı.');
      return;
    }
    setError('');
    const nextChats = { ...chats };
    const session = nextChats[currentChatId];
    if (!session) return;
    const userMessage: AhmetMessage = { id: `${Date.now()}-user`, text, sender: 'user', timestamp: Date.now() };
    const history = Array.isArray(session.apiChatHistory) ? [...session.apiChatHistory] : [];
    history.push({ role: 'user', parts: [{ text }] });
    session.messages = [...session.messages, userMessage];
    session.apiChatHistory = history;
    session.lastModified = Date.now();
    setChats(nextChats);
    setInput('');
    setIsLoading(true);
    try {
      const response = await fetchWithWorkerAuth(AI_CHAT_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: [{ role: 'system', content: HIDDEN_ROLE_PROMPT }, ...history.map((item) => ({ role: item.role === 'model' ? 'assistant' : 'user', content: item.parts[0]?.text || '' }))],
          temperature: 0.7,
          max_tokens: 2048,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error?.message || `İstek başarısız (${response.status})`);
      }
      const content = String(payload?.content || payload?.choices?.[0]?.message?.content || '').trim();
      if (!content) throw new Error('Boş yanıt döndü.');
      const botMessage: AhmetMessage = { id: `${Date.now()}-gemini`, text: content, sender: 'gemini', timestamp: Date.now() };
      const patched = { ...nextChats };
      const patchedSession = patched[currentChatId];
      if (!patchedSession) return;
      const patchedHistory = Array.isArray(patchedSession.apiChatHistory) ? [...patchedSession.apiChatHistory] : [];
      patchedHistory.push({ role: 'model', parts: [{ text: content }] });
      patchedSession.messages = [...patchedSession.messages, botMessage];
      patchedSession.apiChatHistory = patchedHistory;
      patchedSession.lastModified = Date.now();
      if (patchedSession.name === 'Yeni Sohbet') {
        patchedSession.name = content.substring(0, 30) + (content.length > 30 ? '...' : '');
      }
      setChats(patched);
    } catch (e: unknown) {
      setError((e as { message?: string }).message || 'Mesaj gönderilemedi.');
    } finally {
      setIsLoading(false);
    }
  };

  const startNewChat = () => {
    const id = `chat-${Date.now()}`;
    const newChat: ChatSession = { id, name: 'Yeni Sohbet', messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
    setChats((prev) => ({ ...prev, [id]: newChat }));
    setCurrentChatId(id);
  };

  const deleteChat = (chatId: string) => {
    if (!window.confirm('Bu sohbeti silmek istediğinize emin misiniz?')) return;
    setChats((prev) => {
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
    if (currentChatId === chatId) {
      const remain = Object.keys(chats).filter((id) => id !== chatId);
      setCurrentChatId(remain.length > 0 ? remain[0] : null);
    }
  };

  const orderedChats = Object.values(chats).sort((a, b) => b.lastModified - a.lastModified);

  return (
    <section>
      <div className={isSidebarOpen ? 'chat-shell' : 'chat-shell sidebar-closed'}>
        <aside className={isSidebarOpen ? 'chat-sidebar' : 'chat-sidebar collapsed'}>
          <div className="chat-sidebar-head">
            <div>
              <span className="sidebar-section-label">Sohbet alanı</span>
              <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="chat" className="tool-icon" /></span><span>Konuşmalar</span></h3>
            </div>
            <button
              className={isSidebarOpen ? 'chat-sidebar-toggle active' : 'chat-sidebar-toggle'}
              onClick={() => setIsSidebarOpen((prev) => !prev)}
              aria-label={isSidebarOpen ? 'Sohbetleri gizle' : 'Sohbetleri göster'}
              aria-pressed={isSidebarOpen}
              title={isSidebarOpen ? 'Sohbetleri gizle' : 'Sohbetleri göster'}
            >
              <ToolIcon name="panel" className="tool-icon" />
            </button>
          </div>
          {isSidebarOpen ? (
            <>
              <div className="chat-sidebar-top">
                <button className="primary-btn full" onClick={startNewChat}>+ Yeni Sohbet</button>
                <div className="chat-sidebar-meta">Toplam {orderedChats.length} sohbet</div>
              </div>
              <div className="chat-list">
                {orderedChats.map((chat) => (
                  <div key={chat.id} className="chat-row">
                    <button className={chat.id === currentChatId ? 'chat-nav active' : 'chat-nav'} onClick={() => setCurrentChatId(chat.id)}>
                      <span className="chat-nav-title">{chat.name}</span>
                      <span className="chat-nav-meta">{chat.messages.length} mesaj • {new Date(chat.lastModified).toLocaleDateString('tr-TR')}</span>
                    </button>
                    <button className="chat-delete-btn" onClick={() => deleteChat(chat.id)} aria-label="Sohbeti sil">×</button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </aside>
        <div className="chat-main">
          <div className="chat-messages" ref={messagesRef}>
            {(currentChat?.messages || []).map((message) => (
              <div key={message.id} className={message.sender === 'user' ? 'bubble user' : 'bubble bot'}>
                <div>{message.text}</div>
                <small className="muted">{new Date(message.timestamp).toLocaleString('tr-TR')}</small>
              </div>
            ))}
            {(currentChat?.messages || []).length === 0 ? <div className="empty-state compact">Yeni sohbete kısa bir mesaj yazıp akışı başlat.</div> : null}
            {isLoading ? <div className="muted">Ahmet yazıyor...</div> : null}
          </div>
          <div className="chat-input-row">
            <textarea
              className="editor short-editor"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Mesajını yaz..."
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
            />
            <button className="primary-btn" onClick={() => void sendMessage()} disabled={isLoading || !input.trim()}>
              {isLoading ? 'Gönderiliyor...' : 'Gönder'}
            </button>
          </div>
          {error ? <div className="error">{error}</div> : null}
        </div>
      </div>
    </section>
  );
}
