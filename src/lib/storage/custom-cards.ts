/**
 * Custom User Prompt Cards ("Dia-style reusable 1-click workflows").
 * Stored locally in chrome.storage.local; writes are blocked in Incognito windows.
 */

import { shouldSkipPersistence, type PersistenceContext } from '../security/incognito';

export interface CustomPromptCard {
  id: string;
  title: string;
  prompt: string;
  badge: string;
  createdAt: number;
}

const STORAGE_KEY = 'nim_custom_prompt_cards';
const MAX_CARDS = 40;

export async function listCustomCards(): Promise<CustomPromptCard[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const raw = data?.[STORAGE_KEY];
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is CustomPromptCard =>
        !!item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        typeof item.prompt === 'string',
    );
  } catch {
    return [];
  }
}

export async function saveCustomCard(
  input: Omit<CustomPromptCard, 'id' | 'createdAt'>,
  persistence?: PersistenceContext,
): Promise<{ saved: boolean; card?: CustomPromptCard; blockedReason?: string }> {
  if (await shouldSkipPersistence(persistence)) {
    return { saved: false, blockedReason: 'Custom cards cannot be saved in Incognito mode.' };
  }
  const title = input.title.trim().slice(0, 60);
  const prompt = input.prompt.trim().slice(0, 2000);
  const badge = (input.badge || 'Custom').trim().slice(0, 20) || 'Custom';
  if (!title || !prompt) {
    return { saved: false, blockedReason: 'Title and prompt are required.' };
  }

  const card: CustomPromptCard = {
    id: `card_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    prompt,
    badge,
    createdAt: Date.now(),
  };

  const existing = await listCustomCards();
  const next = [card, ...existing].slice(0, MAX_CARDS);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
  }
  return { saved: true, card };
}

export async function deleteCustomCard(
  id: string,
  persistence?: PersistenceContext,
): Promise<CustomPromptCard[]> {
  if (await shouldSkipPersistence(persistence)) {
    return listCustomCards();
  }
  const existing = await listCustomCards();
  const next = existing.filter((c) => c.id !== id);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
  }
  return next;
}
