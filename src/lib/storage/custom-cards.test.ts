import { describe, it, expect, vi, beforeEach } from 'vitest';
import { listCustomCards, saveCustomCard, deleteCustomCard } from './custom-cards';

describe('custom prompt cards storage', () => {
  let store: Record<string, unknown> = {};

  beforeEach(() => {
    store = {};
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 1, incognito: false }]),
      },
      storage: {
        local: {
          get: vi.fn().mockImplementation(async (k: string) => ({ [k]: store[k] })),
          set: vi.fn().mockImplementation(async (obj: Record<string, unknown>) => {
            Object.assign(store, obj);
          }),
        },
      },
    });
  });

  it('saves, lists, and deletes custom workflow cards', async () => {
    const res = await saveCustomCard({
      title: 'Competitor Check',
      prompt: 'Open competitor pricing and compare tiers',
      badge: 'Growth',
    });
    expect(res.saved).toBe(true);
    expect(res.card?.title).toBe('Competitor Check');

    const listed = await listCustomCards();
    expect(listed.length).toBe(1);

    const afterDelete = await deleteCustomCard(listed[0].id);
    expect(afterDelete.length).toBe(0);
  });

  it('blocks saving in incognito mode', async () => {
    vi.stubGlobal('chrome', {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 9, incognito: true }]),
      },
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn(),
        },
      },
    });

    const res = await saveCustomCard({
      title: 'Secret',
      prompt: 'Should not save',
      badge: 'Custom',
    });
    expect(res.saved).toBe(false);
    expect(res.blockedReason).toContain('Incognito');
  });
});
