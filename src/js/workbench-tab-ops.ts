export type TabCloseMode = 'current' | 'others' | 'right' | 'all';

export const getTabActionTargets = (
  orderedIds: readonly string[],
  targetId: string,
  mode: TabCloseMode
): string[] => {
  const index = orderedIds.indexOf(targetId);
  if (index < 0) return [];
  switch (mode) {
    case 'current':
      return [targetId];
    case 'others':
      return orderedIds.filter((id) => id !== targetId);
    case 'right':
      return orderedIds.slice(index + 1);
    case 'all':
      return [...orderedIds];
  }
};

/** 返回从数组移除 sourceId 后插入到 targetIndex（以剩余项为基准）的新数组。 */
export const reorderTabIds = (
  orderedIds: readonly string[],
  sourceId: string,
  targetIndex: number
): string[] => {
  const currentIndex = orderedIds.indexOf(sourceId);
  if (currentIndex < 0) return [...orderedIds];
  const remaining = orderedIds.filter((id) => id !== sourceId);
  const safeIndex = Number.isFinite(targetIndex)
    ? Math.max(0, Math.min(remaining.length, Math.trunc(targetIndex)))
    : remaining.length;
  return [
    ...remaining.slice(0, safeIndex),
    sourceId,
    ...remaining.slice(safeIndex),
  ];
};
