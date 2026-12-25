import { describe, expect, it, vi } from 'vitest';
import {
  addRecentToolId,
  FAVORITE_TOOLS_KEY,
  loadToolIds,
  mergeHomeShortcutIds,
  RECENT_TOOLS_KEY,
  sanitizeToolIds,
  saveToolIds,
  toggleFavoriteToolId,
  type ToolStorageLike,
} from '../js/workbench-history';

function createMemoryStorage(): ToolStorageLike & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('workbench favorites and recent storage', () => {
  it('round-trips JSON arrays and survives malformed JSON or unavailable storage', () => {
    const storage = createMemoryStorage();
    expect(
      saveToolIds(storage, RECENT_TOOLS_KEY, ['merge-pdf', 'split-pdf'])
    ).toBe(true);
    expect(loadToolIds(storage, RECENT_TOOLS_KEY)).toEqual([
      'merge-pdf',
      'split-pdf',
    ]);
    storage.data.set(RECENT_TOOLS_KEY, '{broken');
    expect(loadToolIds(storage, RECENT_TOOLS_KEY)).toEqual([]);
    storage.data.set(RECENT_TOOLS_KEY, JSON.stringify({ id: 'merge-pdf' }));
    expect(loadToolIds(storage, RECENT_TOOLS_KEY)).toEqual([]);
    expect(loadToolIds(null, RECENT_TOOLS_KEY)).toEqual([]);

    const throwing: ToolStorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadToolIds(throwing, FAVORITE_TOOLS_KEY)).toEqual([]);
    expect(saveToolIds(throwing, FAVORITE_TOOLS_KEY, ['merge-pdf'])).toBe(
      false
    );
  });

  it('deduplicates recent tools by moving the reopened tool to front and caps the list', () => {
    let recent = ['a', 'b', 'c', 'd', 'e', 'f'];
    recent = addRecentToolId(recent, 'd');
    expect(recent).toEqual(['d', 'a', 'b', 'c', 'e', 'f']);
    recent = addRecentToolId(recent, 'g');
    expect(recent).toEqual(['g', 'd', 'a', 'b', 'c', 'e']);
    expect(recent).toHaveLength(6);
  });

  it('filters disabled and unknown tools while preserving recency order', () => {
    const ids = sanitizeToolIds(['c', 'a', 'c', 'disabled', 'unknown', 'b'], {
      isKnownTool: (id) => id !== 'unknown',
      isToolDisabled: (id) => id === 'disabled',
      limit: 3,
    });
    expect(ids).toEqual(['c', 'a', 'b']);
  });

  it('toggles favorites without mutating the input and merges home shortcuts deduplicated', () => {
    const initial = ['a'];
    const added = toggleFavoriteToolId(initial, 'b');
    expect(added).toEqual({ ids: ['a', 'b'], isFavorite: true });
    expect(initial).toEqual(['a']);
    expect(toggleFavoriteToolId(added.ids, 'a')).toEqual({
      ids: ['b'],
      isFavorite: false,
    });
    expect(mergeHomeShortcutIds(['b', 'a'], ['a', 'c', 'd'], 3)).toEqual([
      'b',
      'a',
      'c',
    ]);
  });

  it('calls storage setItem exactly once per persisted change', () => {
    const storage = createMemoryStorage();
    const spy = vi.spyOn(storage, 'setItem');
    saveToolIds(storage, FAVORITE_TOOLS_KEY, ['x']);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
