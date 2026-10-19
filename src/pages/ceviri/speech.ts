/** Pronunciation via the browser's speechSynthesis (no-op where unsupported). */
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

export const speakText = (text: string, lang: 'en-US' | 'tr-TR'): boolean => {
  const content = text.trim();
  if (!content || !canSpeak()) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(content.slice(0, 600));
    utterance.lang = lang;
    const prefix = lang.slice(0, 2).toLowerCase();
    const voices = synth.getVoices();
    const voice = voices.find((item) => item.lang?.toLowerCase() === lang.toLowerCase())
      || voices.find((item) => item.lang?.toLowerCase().startsWith(prefix));
    if (voice) utterance.voice = voice;
    utterance.rate = 0.95;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
};
