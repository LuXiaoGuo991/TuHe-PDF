export const RECENT_TOOLS_KEY = 'tuhe.recentTools';
export const FAVORITE_TOOLS_KEY = 'tuhe.favoriteTools';
export const MAX_RECENT_TOOLS = 6;

export interface ToolStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface FilterToolIdsOptions {
  isKnownTool?: (id: string) => boolean;
  isToolDisabled?: (id: string) => boolean;
  limit?: number;
}

export const loadToolIds = (
  storage: ToolStorageLike | null,
  key: string
): string[] => {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string => typeof item === 'string' && item.trim() !== ''
    );
  } catch {
    return [];
  }
};

export const saveToolIds = (
  storage: ToolStorageLike | null,
  key: string,
  ids: string[]
): boolean => {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
};

export const sanitizeToolIds = (
  ids: readonly string[],
  options: FilterToolIdsOptions = {}
): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  for (const id of ids) {
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    if (options.isKnownTool && !options.isKnownTool(id)) continue;
    if (options.isToolDisabled?.(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= limit) break;
  }
  return result;
};

export const addRecentToolId = (
  recentIds: readonly string[],
  toolId: string,
  limit = MAX_RECENT_TOOLS
): string[] => {
  if (!toolId || limit <= 0) return [];
  return [toolId, ...recentIds.filter((id) => id && id !== toolId)].slice(
    0,
    limit
  );
};

export const toggleFavoriteToolId = (
  favoriteIds: readonly string[],
  toolId: string
): { ids: string[]; isFavorite: boolean } => {
  const isFavorite = favoriteIds.includes(toolId);
  return {
    ids: isFavorite
      ? favoriteIds.filter((id) => id !== toolId)
      : [...favoriteIds, toolId],
    isFavorite: !isFavorite,
  };
};

export const mergeHomeShortcutIds = (
  favoriteIds: readonly string[],
  recentIds: readonly string[],
  limit = 8
): string[] => {
  const merged = new Set<string>([...favoriteIds, ...recentIds]);
  return Array.from(merged).slice(0, limit);
};
