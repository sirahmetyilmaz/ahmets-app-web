import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ToolIcon, OPENROUTER_MODEL, AI_CHAT_API_URL, CHATS_STORAGE_KEY, CURRENT_CHAT_ID_KEY, HIDDEN_ROLE_PROMPT, loadJson, saveJson, copyText,
  fetchWithWorkerAuth,
} from '../app/shared';
import type { AhmetMessage, ChatSession } from '../app/shared';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { ChatMarkdown } from './chat/ChatMarkdown';
import { NEW_CHAT_SENTINEL_NAME, buildRequestMessages, capApiHistory, pickMostRecentChatId, titleFromFirstMessage } from './chat/chatModel';

const isNarrowScreen = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1100px)').matches;
/** The open chat is a per-device choice (the synced '@AhmetGPT:currentChatId' is only read once, for migration). */
const LOCAL_CURRENT_CHAT_ID_KEY = '@AhmetGPT:currentChatIdLocal';
const REQUEST_TIMEOUT_MS = 90000;
const EXAMPLE_PROMPTS = [
  'Bugün için kısa bir motivasyon cümlesi yaz',
  'Akşam yemeği için 20 dakikalık bir tarif öner',
  'İngilizce pratik yapmam için 5 basit cümle yaz',
];

const readStoredChatId = (): string | null => {
  try {
    return localStorage.getItem(LOCAL_CURRENT_CHAT_ID_KEY) || localStorage.getItem(CURRENT_CHAT_ID_KEY);
  } catch {
    return null;
  }
};

const getErrorMessage = (status: number, serverMessage: string) => {
  if (status === 413) return 'Mesaj çok uzun. Daha kısa bir mesaj yazmayı ya da yeni bir sohbet başlatmayı dene.';
  if (status === 400) return serverMessage || 'İstek işlenemedi. Mesajı kısaltıp tekrar dene.';
  if (status === 401 || status === 403) return 'AhmetGPT için oturum doğrulanamadı. Çıkış yapıp tekrar giriş yapmayı dene.';
  if (status === 429) return 'Çok fazla istek gönderildi ya da ücretsiz modelin limiti doldu. Biraz bekleyip tekrar dene.';
  // The Worker explains which service failed (e.g. "Groq henüz ayarlanmadı"); show that when given.
  if (status >= 500) return serverMessage || 'Yapay zekâ servisi şu an yanıt vermiyor. Biraz sonra tekrar dene.';
  return serverMessage || `İstek başarısız (${status}).`;
};

const displayName = (name?: string) => (!name || name === NEW_CHAT_SENTINEL_NAME ? 'Yeni Sohbet' : name);

/** AI service picker: "auto" tries Gemini → Groq → OpenRouter. A per-device choice (never synced). */
type AiProviderChoice = 'auto' | 'gemini' | 'groq' | 'openrouter';
const AI_PROVIDER_KEY = 'ui:aiProvider';
const AI_PROVIDER_OPTIONS: Array<{ id: AiProviderChoice; label: string }> = [
  { id: 'auto', label: 'Otomatik' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'groq', label: 'Groq' },
  { id: 'openrouter', label: 'OpenRouter' },
];
const readAiProvider = (): AiProviderChoice => {
  try {
    const stored = localStorage.getItem(AI_PROVIDER_KEY);
    return AI_PROVIDER_OPTIONS.some((option) => option.id === stored) ? (stored as AiProviderChoice) : 'auto';
  } catch {
    return 'auto';
  }
};

export function AhmetGptPage() {
  const { showToast } = useToast();
  const [chats, setChats] = useState<Record<string, ChatSession>>(() => loadJson<Record<string, ChatSession>>(CHATS_STORAGE_KEY, {}));
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => {
    const stored = readStoredChatId();
    const initialChats = loadJson<Record<string, ChatSession>>(CHATS_STORAGE_KEY, {});
    if (stored && initialChats[stored]) return stored;
    return pickMostRecentChatId(initialChats);
  });
  const [input, setInput] = useState('');
  const [aiProvider, setAiProvider] = useState<AiProviderChoice>(readAiProvider);
  // Which services the Worker has keys for (null until known; then unconfigured ones are marked).
  const [providerAvailability, setProviderAvailability] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    if (!AI_CHAT_API_URL) return;
    let alive = true;
    fetchWithWorkerAuth(AI_CHAT_API_URL, { method: 'GET' })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { providers?: Array<{ id: string; available: boolean }> } | null) => {
        if (!alive || !Array.isArray(payload?.providers)) return;
        setProviderAvailability(Object.fromEntries(payload.providers.map((entry) => [entry.id, Boolean(entry.available)])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const chooseAiProvider = (next: AiProviderChoice) => {
    setAiProvider(next);
    try {
      localStorage.setItem(AI_PROVIDER_KEY, next);
    } catch {
      // device-local preference only
    }
  };
  // Chat whose reply is loading (one request at a time); "yazıyor…" is shown only there.
  const [loadingChatId, setLoadingChatId] = useState<string | null>(null);
  const isLoading = loadingChatId !== null;
  const [error, setError] = useState('');
  // Chat whose last request failed or was stopped; "Tekrar dene" is offered only there.
  const [failedChatId, setFailedChatId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !isNarrowScreen());
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const isLoadingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameTargetId = renameTarget?.id ?? null;

  useEffect(() => () => abortRef.current?.abort(), []);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // An undo applied from storage after this page instance was replaced: reload the live chats.
  useStorageRestoreListener([CHATS_STORAGE_KEY], () => {
    const next = loadJson<Record<string, ChatSession>>(CHATS_STORAGE_KEY, {});
    if (!next || typeof next !== 'object' || Array.isArray(next)) return;
    setChats(next);
    const selected = readStoredChatId();
    if (selected && next[selected]) setCurrentChatId(selected);
  });

  // Runs after the Modal's own focus handling, so the name field gets focus when the dialog opens.
  useEffect(() => {
    if (!renameTargetId) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renameTargetId]);

  useEffect(() => {
    if (Object.keys(chats).length === 0) {
      const id = `chat-${Date.now()}`;
      const firstChat: ChatSession = { id, name: NEW_CHAT_SENTINEL_NAME, messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
      setChats({ [id]: firstChat });
      setCurrentChatId(id);
      return;
    }
    // The open chat was deleted (here or on another device): fall back to the most recent one.
    if (!currentChatId || !chats[currentChatId]) {
      setCurrentChatId(pickMostRecentChatId(chats));
    }
  }, [chats, currentChatId]);

  useEffect(() => {
    if (Object.keys(chats).length > 0) {
      saveJson(CHATS_STORAGE_KEY, chats);
    }
  }, [chats]);

  useEffect(() => {
    if (!currentChatId) return;
    try {
      localStorage.setItem(LOCAL_CURRENT_CHAT_ID_KEY, currentChatId);
    } catch {
      // Storage full / unavailable: the selection is just not remembered.
    }
  }, [currentChatId]);

  const currentChat = currentChatId ? chats[currentChatId] : null;
  const currentMessages = currentChat?.messages || [];
  const isWaitingHere = loadingChatId !== null && loadingChatId === currentChatId;

  const scrollToBottom = () => {
    const node = messagesRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
    stickToBottomRef.current = true;
    setShowScrollDown(false);
  };

  // Switching chats always starts at the newest message.
  useLayoutEffect(() => {
    scrollToBottom();
  }, [currentChatId]);

  // New messages only scroll when the user is already at the bottom (never yanks them while reading).
  useLayoutEffect(() => {
    if (stickToBottomRef.current) scrollToBottom();
    else setShowScrollDown(true);
  }, [currentMessages.length, isWaitingHere]);

  const handleMessagesScroll = () => {
    const node = messagesRef.current;
    if (!node) return;
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    stickToBottomRef.current = atBottom;
    if (atBottom) setShowScrollDown(false);
  };

  const requestReply = async (chatId: string, messages: AhmetMessage[]) => {
    if (!AI_CHAT_API_URL) return;
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    isLoadingRef.current = true;
    setLoadingChatId(chatId);
    setError('');
    setFailedChatId(null);
    try {
      const response = await fetchWithWorkerAuth(AI_CHAT_API_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          provider: aiProvider,
          messages: buildRequestMessages(messages, HIDDEN_ROLE_PROMPT),
          temperature: 0.7,
          max_tokens: 2048,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const serverMessage = String(payload?.message || payload?.error?.message || '');
        throw new Error(getErrorMessage(response.status, serverMessage));
      }
      const content = String(payload?.content || payload?.choices?.[0]?.message?.content || '').trim();
      if (!content) throw new Error('Boş yanıt döndü. Tekrar dene.');
      const botMessage: AhmetMessage = {
        id: `${Date.now()}-gemini`,
        text: content,
        sender: 'gemini',
        timestamp: Date.now(),
        ...(typeof payload?.provider === 'string' ? { provider: payload.provider } : {}),
        ...(typeof payload?.providerLabel === 'string' ? { providerLabel: payload.providerLabel } : {}),
        ...(typeof payload?.model === 'string' ? { model: payload.model.slice(0, 80) } : {}),
      };
      setChats((prev) => {
        const current = prev[chatId];
        if (!current) return prev;
        const patchedHistory = Array.isArray(current.apiChatHistory) ? [...current.apiChatHistory] : [];
        patchedHistory.push({ role: 'model', parts: [{ text: content }] });
        const firstUserText = current.messages.find((message) => message.sender === 'user')?.text || '';
        return {
          ...prev,
          [chatId]: {
            ...current,
            messages: [...current.messages, botMessage],
            apiChatHistory: capApiHistory(patchedHistory),
            lastModified: Date.now(),
            name: current.name === NEW_CHAT_SENTINEL_NAME && firstUserText ? titleFromFirstMessage(firstUserText) : current.name,
          },
        };
      });
    } catch (e: unknown) {
      const aborted = controller.signal.aborted || (e as { name?: string })?.name === 'AbortError';
      const message = timedOut
        ? 'Yanıt çok uzun sürdü. Tekrar dene.'
        : aborted
          ? 'Yanıt durduruldu.'
          : String((e as { message?: string })?.message || '').toLocaleLowerCase('tr-TR').includes('failed to fetch')
            ? 'Bağlantı kurulamadı. İnternet bağlantını kontrol et.'
            : (e as { message?: string }).message || 'Mesaj gönderilemedi.';
      setError(message);
      setFailedChatId(chatId);
    } finally {
      window.clearTimeout(timeoutId);
      if (abortRef.current === controller) abortRef.current = null;
      isLoadingRef.current = false;
      setLoadingChatId(null);
    }
  };

  const sendMessage = async (preset?: string) => {
    // Guard against Enter / double clicks while a reply is still loading.
    if (isLoadingRef.current) return;
    const text = (preset ?? input).trim();
    if (!text || !currentChatId) return;
    if (!AI_CHAT_API_URL) {
      setError('AhmetGPT şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.');
      return;
    }
    setError('');
    const chatId = currentChatId;
    const session = chats[chatId];
    if (!session) return;
    const userMessage: AhmetMessage = { id: `${Date.now()}-user`, text, sender: 'user', timestamp: Date.now() };
    const history = Array.isArray(session.apiChatHistory) ? [...session.apiChatHistory] : [];
    history.push({ role: 'user', parts: [{ text }] });
    const nextMessages = [...session.messages, userMessage];
    // Functional updates on copies: chats changed while the reply is loading are kept.
    setChats((prev) => {
      const current = prev[chatId];
      if (!current) return prev;
      const hasUserMessage = current.messages.some((message) => message.sender === 'user');
      return {
        ...prev,
        [chatId]: {
          ...current,
          messages: [...current.messages, userMessage],
          apiChatHistory: capApiHistory(history),
          lastModified: Date.now(),
          // The chat is named after the user's first message.
          name: current.name === NEW_CHAT_SENTINEL_NAME && !hasUserMessage ? titleFromFirstMessage(text) : current.name,
        },
      };
    });
    setInput('');
    stickToBottomRef.current = true;
    await requestReply(chatId, nextMessages);
  };

  // Resends the last (unanswered) user message without adding it again.
  const lastMessage = currentMessages[currentMessages.length - 1];
  const hasUnansweredUserMessage = lastMessage?.sender === 'user';
  // Offered whenever the open chat ends with an unanswered message (also after a reload / remount
  // or a reply lost elsewhere), not only right after a failed request.
  const canRetry = !isLoading && hasUnansweredUserMessage && Boolean(AI_CHAT_API_URL);
  const visibleError = error && (failedChatId === currentChatId || !failedChatId) ? error : '';

  const retryLast = async () => {
    if (isLoadingRef.current || !currentChatId || !currentChat) return;
    const messages = currentChat.messages;
    if (messages.length === 0 || messages[messages.length - 1]?.sender !== 'user') return;
    stickToBottomRef.current = true;
    await requestReply(currentChatId, messages);
  };

  const stopReply = () => {
    abortRef.current?.abort();
  };

  const copyToClipboard = async (text: string, label = 'Yanıt kopyalandı.') => {
    try {
      await copyText(text);
      showToast({ message: label, tone: 'success' });
    } catch {
      showToast({ message: 'Kopyalanamadı.', tone: 'error' });
    }
  };

  const saveRename = () => {
    if (!renameTarget) return;
    const name = renameTarget.name.trim();
    if (!name) return;
    const { id } = renameTarget;
    setChats((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], name } } : prev));
    setRenameTarget(null);
  };

  const closeListOnNarrow = () => {
    if (isNarrowScreen()) setIsSidebarOpen(false);
  };

  const selectChat = (chatId: string) => {
    setCurrentChatId(chatId);
    closeListOnNarrow();
  };

  const startNewChat = () => {
    // An empty chat is already "new": reuse it instead of piling up empty sessions.
    if (currentChat && currentChat.messages.length === 0) {
      closeListOnNarrow();
      inputRef.current?.focus();
      return;
    }
    const id = `chat-${Date.now()}`;
    const newChat: ChatSession = { id, name: NEW_CHAT_SENTINEL_NAME, messages: [], createdAt: Date.now(), lastModified: Date.now(), apiChatHistory: [] };
    setChats((prev) => ({ ...prev, [id]: newChat }));
    setCurrentChatId(id);
    closeListOnNarrow();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const confirmDeleteChat = () => {
    const chatId = deleteTargetId;
    if (!chatId) return;
    setDeleteTargetId(null);
    if (loadingChatId === chatId) abortRef.current?.abort();
    const remaining = { ...chats };
    delete remaining[chatId];
    setChats((prev) => {
      const next = { ...prev };
      delete next[chatId];
      return next;
    });
    if (failedChatId === chatId) {
      setFailedChatId(null);
      setError('');
    }
    const wasCurrent = currentChatId === chatId;
    if (wasCurrent) {
      setCurrentChatId(pickMostRecentChatId(remaining));
    }
    const snapshot = chats[chatId];
    showToast({
      message: 'Sohbet silindi.',
      action: snapshot
        ? {
            label: 'Geri al',
            onAction: () => {
              if (mountedRef.current) {
                setChats((prev) => (prev[chatId] ? prev : { ...prev, [chatId]: snapshot }));
                if (wasCurrent) setCurrentChatId(chatId);
                return;
              }
              // The toast outlived this page instance: restore in storage; the live page reloads.
              const stored = loadJson<unknown>(CHATS_STORAGE_KEY, {});
              let raw: string | null = null;
              try {
                raw = localStorage.getItem(CHATS_STORAGE_KEY);
              } catch {
                raw = null;
              }
              const storedIsObject = Boolean(stored) && typeof stored === 'object' && !Array.isArray(stored);
              if (raw && !storedIsObject) {
                showToast({ message: 'Sohbetler okunamadı; geri alınamadı.', tone: 'error' });
                return;
              }
              const current = (storedIsObject ? stored : {}) as Record<string, ChatSession>;
              if (!current[chatId]) saveJson(CHATS_STORAGE_KEY, { ...current, [chatId]: snapshot });
              if (wasCurrent) {
                try {
                  localStorage.setItem(LOCAL_CURRENT_CHAT_ID_KEY, chatId);
                } catch {
                  // Selection is optional.
                }
              }
              notifyStorageRestored(CHATS_STORAGE_KEY);
            },
          }
        : undefined,
    });
  };

  const orderedChats = Object.entries(chats)
    .map(([, chat]) => chat)
    .filter(Boolean)
    .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
  const deleteTarget = deleteTargetId ? chats[deleteTargetId] : null;

  return (
    <section className="gpt-page">
      <div className={isSidebarOpen ? 'chat-shell gpt-shell' : 'chat-shell gpt-shell sidebar-closed'}>
        <aside className={isSidebarOpen ? 'chat-sidebar gpt-sidebar' : 'chat-sidebar gpt-sidebar collapsed'}>
          <div className="chat-sidebar-head">
            {isSidebarOpen ? (
              <h3 className="gpt-sidebar-title"><span className="card-title-icon"><ToolIcon name="chat" className="tool-icon" /></span><span>Sohbetler</span><span className="gpt-count">{orderedChats.length}</span></h3>
            ) : null}
            <button
              type="button"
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
              <button type="button" className="primary-btn full gpt-new-btn" onClick={startNewChat}>+ Yeni sohbet</button>
              <div className="chat-list gpt-chat-list">
                {orderedChats.map((chat) => (
                  <div key={chat.id} className={chat.id === currentChatId ? 'gpt-chat-row active' : 'gpt-chat-row'}>
                    <button type="button" className="gpt-chat-nav" onClick={() => selectChat(chat.id)} aria-current={chat.id === currentChatId ? 'true' : undefined}>
                      <span className="gpt-chat-nav-title">{displayName(chat.name)}</span>
                      <span className="gpt-chat-nav-meta">
                        {chat.id === loadingChatId ? 'yazıyor…' : `${chat.messages.length} mesaj • ${new Date(chat.lastModified).toLocaleDateString('tr-TR')}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="gpt-row-icon"
                      onClick={() => setRenameTarget({ id: chat.id, name: chat.name === NEW_CHAT_SENTINEL_NAME ? '' : chat.name })}
                      aria-label={`${displayName(chat.name)} sohbetini yeniden adlandır`}
                      title="Yeniden adlandır"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="gpt-row-icon danger"
                      onClick={() => setDeleteTargetId(chat.id)}
                      aria-label={`${displayName(chat.name)} sohbetini sil`}
                      title="Sohbeti sil"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </aside>
        <div className="chat-main gpt-main">
          <div className="gpt-main-head">
            <div className="gpt-main-title">
              <span className="gpt-avatar" aria-hidden="true">A</span>
              <div>
                <strong>{displayName(currentChat?.name)}</strong>
                <span>{isWaitingHere ? 'AhmetGPT yazıyor…' : 'AhmetGPT • ücretsiz modeller'}</span>
              </div>
            </div>
            <div className="gpt-head-actions">
              <label className="gpt-provider">
                <span className="gpt-provider-label">Servis</span>
                <select
                  className="text-input gpt-provider-select"
                  value={aiProvider}
                  onChange={(event) => chooseAiProvider(event.target.value as AiProviderChoice)}
                  aria-label="Yapay zekâ servisi"
                  title="Otomatik: Gemini → Groq → OpenRouter sırasıyla dener, biri olmazsa sonrakine geçer."
                >
                  {AI_PROVIDER_OPTIONS.map((option) => {
                    const unavailable = option.id !== 'auto' && providerAvailability !== null && providerAvailability[option.id] === false;
                    return (
                      <option key={option.id} value={option.id}>
                        {option.label}{unavailable ? ' (ayarlı değil)' : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              {currentChat && currentChat.messages.length > 0 ? (
                <button type="button" className="gpt-head-btn" onClick={startNewChat}>+ Yeni</button>
              ) : null}
            </div>
          </div>
          <div className="chat-messages gpt-messages" ref={messagesRef} onScroll={handleMessagesScroll} aria-live="polite">
            {currentMessages.length === 0 && !isWaitingHere ? (
              <div className="gpt-empty">
                <span className="gpt-avatar large" aria-hidden="true">A</span>
                <strong>Selam kanka! Ne konuşalım?</strong>
                <span>Bir örnekle başla ya da aklına geleni yaz.</span>
                <div className="gpt-examples">
                  {EXAMPLE_PROMPTS.map((prompt) => (
                    <button key={prompt} type="button" className="gpt-example" onClick={() => void sendMessage(prompt)} disabled={isLoading}>
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {currentMessages.map((message) => (
              <div key={message.id} className={message.sender === 'user' ? 'gpt-msg user' : 'gpt-msg bot'}>
                {message.sender !== 'user' ? <span className="gpt-avatar" aria-hidden="true">A</span> : null}
                <div className={message.sender === 'user' ? 'gpt-bubble user' : 'gpt-bubble bot'}>
                  {message.sender === 'user' ? (
                    <div className="gpt-bubble-text">{message.text}</div>
                  ) : (
                    <ChatMarkdown text={message.text} onCopyCode={(code) => void copyToClipboard(code, 'Kod kopyalandı.')} />
                  )}
                  <div className="gpt-bubble-meta">
                    <small>
                      {new Date(message.timestamp).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      {message.sender !== 'user' && message.providerLabel ? (
                        <span className="gpt-provider-tag" title={message.model || undefined}> · {message.providerLabel}</span>
                      ) : null}
                    </small>
                    {message.sender !== 'user' ? (
                      <button type="button" className="gpt-copy-btn" onClick={() => void copyToClipboard(message.text)}>Kopyala</button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
            {isWaitingHere ? (
              <div className="gpt-msg bot">
                <span className="gpt-avatar" aria-hidden="true">A</span>
                <div className="gpt-bubble bot gpt-typing" aria-label="AhmetGPT yazıyor">
                  <span /><span /><span />
                </div>
              </div>
            ) : null}
          </div>
          {showScrollDown ? (
            <button type="button" className="gpt-scroll-down" onClick={scrollToBottom}>↓ Yeni mesajlar</button>
          ) : null}
          {visibleError || canRetry ? (
            <div className="gpt-error-row" role={visibleError ? 'alert' : 'status'}>
              <span>{visibleError || 'Son mesajın henüz yanıtlanmadı.'}</span>
              {canRetry ? (
                <button type="button" className="secondary-btn gpt-retry-btn" onClick={() => void retryLast()}>Tekrar dene</button>
              ) : null}
            </div>
          ) : null}
          <div className="gpt-input-bar">
            <textarea
              ref={inputRef}
              className="gpt-input"
              value={input}
              rows={1}
              onChange={(event) => setInput(event.target.value)}
              placeholder={isLoading && !isWaitingHere ? 'Diğer sohbetteki yanıt bekleniyor…' : 'Mesajını yaz… (Enter gönderir, Shift+Enter yeni satır)'}
              aria-label="Mesaj"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (isLoading) return;
                  void sendMessage();
                }
              }}
            />
            {isWaitingHere ? (
              <button type="button" className="secondary-btn gpt-send-btn" onClick={stopReply}>
                Durdur
              </button>
            ) : (
              <button type="button" className="primary-btn gpt-send-btn" onClick={() => void sendMessage()} disabled={!input.trim() || isLoading}>
                Gönder
              </button>
            )}
          </div>
          <p className="gpt-privacy-note">
            Yanıtlar ücretsiz yapay zekâ servislerinden (Google Gemini, Groq, OpenRouter) gelir; mesajların bu servislere iletilir
            ve sağlayıcı tarafından saklanabilir veya model eğitiminde kullanılabilir. Kişisel, sağlık, finans veya başka hassas
            bilgi yazma. Yanıtlar hatalı olabilir; önemli konularda doğrula.
          </p>
        </div>
      </div>
      <Modal
        open={renameTarget !== null}
        title="Sohbeti yeniden adlandır"
        onClose={() => setRenameTarget(null)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setRenameTarget(null)}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={saveRename} disabled={!renameTarget?.name.trim()}>Kaydet</button>
          </>
        }
      >
        <input
          ref={renameInputRef}
          className="text-input"
          value={renameTarget?.name || ''}
          maxLength={80}
          placeholder="Sohbet adı"
          aria-label="Sohbet adı"
          onChange={(event) => setRenameTarget((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              saveRename();
            }
          }}
        />
      </Modal>
      <Modal
        open={deleteTargetId !== null}
        title="Sohbeti sil"
        onClose={() => setDeleteTargetId(null)}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setDeleteTargetId(null)}>Vazgeç</button>
            <button type="button" className="danger-btn" onClick={confirmDeleteChat}>Sil</button>
          </>
        }
      >
        <p className="gpt-modal-text">
          “{displayName(deleteTarget?.name)}” sohbeti ve {deleteTarget?.messages.length ?? 0} mesajı silinecek.
        </p>
      </Modal>
    </section>
  );
}
