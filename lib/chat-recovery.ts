export type RecoverableMessage = {
  id: string; role: 'user' | 'assistant'; content: string; timestamp: Date;
  pending?: boolean; transportError?: boolean;
  costUsd?: number; retryCostUsd?: number;
  diagnosis?: unknown; clarify?: unknown; isCalcCard?: boolean;
};

export const interruptedReplyText = (lang: 'ru' | 'kk') => lang === 'kk'
  ? 'Жауап аяқталмады немесе тоқтатылды. Қаласаңыз, қайта жіберіңіз.'
  : 'Ответ не завершён или остановлен. При желании повторите запрос.';

/** Preserve the original user request and make an interrupted final reply explicitly retryable. */
export function recoverInterruptedMessages<T extends RecoverableMessage>(messages: T[], text: string): T[] {
  const last = messages[messages.length - 1];
  if (!last) return messages;
  if (last.role === 'user') {
    return [...messages, { id: last.id + '-interrupted', role: 'assistant', content: text, timestamp: last.timestamp, pending: false, transportError: true, costUsd: last.retryCostUsd } as T];
  }
  if (last.pending || (!last.content && !last.diagnosis && !last.clarify && !last.isCalcCard)) {
    return [...messages.slice(0, -1), { ...last, content: text, pending: false, transportError: true }];
  }
  return messages;
}
