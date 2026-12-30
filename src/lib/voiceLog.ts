export interface VoiceLogEntry {
  at: number;
  key: string;
  text: string;
  action: 'speak' | 'skip' | 'cancel' | 'unlock';
  reason?: string;
  lang?: string;
  kind?: string;
  source?: string;
  priority?: number;
}

/** 统一的语音探针：手动读词/例句、听音摘果、引导句和队列跳过都会进同一份日志。 */
export function appendVoiceLog(entry: VoiceLogEntry): void {
  if (typeof window === 'undefined') return;
  const holder = window as typeof window & { __VOICE_LOG__?: VoiceLogEntry[] };
  if (!Array.isArray(holder.__VOICE_LOG__)) holder.__VOICE_LOG__ = [];
  holder.__VOICE_LOG__.push(entry);
  if (holder.__VOICE_LOG__.length > 450) holder.__VOICE_LOG__.splice(0, 70);
}

