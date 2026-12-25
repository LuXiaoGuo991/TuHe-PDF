export interface SearchCatalogTool {
  id: string;
  name: string;
  subtitle?: string;
  icon: string;
  href: string;
}

export interface SearchCatalogCategory {
  name: string;
  tools: SearchCatalogTool[];
}

export interface ToolSearchEntry {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  category: string;
  categoryLabel: string;
  aliases: string[];
  details: string[];
}

export interface BuildToolSearchOptions {
  translateToolName?: (tool: SearchCatalogTool) => string;
  translateToolSubtitle?: (tool: SearchCatalogTool) => string;
  translateCategoryName?: (category: SearchCatalogCategory) => string;
  isToolDisabled?: (id: string) => boolean;
}

const POPULAR_CATEGORY = 'Popular Tools';

export const normalizeSearchText = (value: string): string =>
  value.normalize('NFKC').toLocaleLowerCase().trim();

const compactSearchText = (value: string): string =>
  normalizeSearchText(value).replace(/[\s_-]+/g, '');

const uniqueStrings = (values: Array<string | undefined>): string[] =>
  Array.from(new Set(values.map((v) => v?.trim() || '').filter(Boolean)));

export const buildToolSearchIndex = (
  categories: SearchCatalogCategory[],
  options: BuildToolSearchOptions = {}
): ToolSearchEntry[] => {
  const byId = new Map<string, ToolSearchEntry>();

  categories.forEach((category) => {
    const categoryLabel =
      options.translateCategoryName?.(category) || category.name;
    category.tools.forEach((tool) => {
      if (!tool.href || options.isToolDisabled?.(tool.id)) return;
      const name = options.translateToolName?.(tool) || tool.name;
      const subtitle =
        options.translateToolSubtitle?.(tool) || tool.subtitle || '';
      const existing = byId.get(tool.id);
      if (existing) {
        existing.aliases = uniqueStrings([...existing.aliases, tool.name]);
        existing.details = uniqueStrings([
          ...existing.details,
          tool.subtitle,
          category.name,
          categoryLabel,
        ]);
        if (
          existing.category === POPULAR_CATEGORY &&
          category.name !== POPULAR_CATEGORY
        ) {
          existing.category = category.name;
          existing.categoryLabel = categoryLabel;
        }
        return;
      }

      byId.set(tool.id, {
        id: tool.id,
        name,
        subtitle,
        icon: tool.icon,
        category: category.name,
        categoryLabel,
        aliases: uniqueStrings([tool.name]),
        details: uniqueStrings([
          subtitle,
          tool.subtitle,
          category.name,
          categoryLabel,
        ]),
      });
    });
  });

  return Array.from(byId.values());
};

const fieldScore = (
  rawValue: string,
  token: string,
  compactToken: string,
  weights: { exact: number; prefix: number; includes: number }
): number => {
  const value = normalizeSearchText(rawValue);
  if (!value) return 0;
  const compact = value.replace(/[\s_-]+/g, '');
  if (value === token || (compactToken && compact === compactToken)) {
    return weights.exact;
  }
  if (
    value.startsWith(token) ||
    (compactToken && compact.startsWith(compactToken))
  ) {
    return weights.prefix;
  }
  if (
    value.includes(token) ||
    (compactToken && compact.includes(compactToken))
  ) {
    return weights.includes;
  }
  return 0;
};

export const scoreToolSearchEntry = (
  entry: ToolSearchEntry,
  query: string
): number => {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return 0;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const compactQuery = compactSearchText(query);

  const normalizedId = normalizeSearchText(entry.id).replace(/-/g, ' ');
  let total = 0;
  for (const token of tokens) {
    const compactToken = token.replace(/[\s_-]+/g, '');
    const best = Math.max(
      fieldScore(entry.name, token, compactToken, {
        exact: 120,
        prefix: 85,
        includes: 60,
      }),
      fieldScore(entry.id, token, compactToken, {
        exact: 115,
        prefix: 80,
        includes: 55,
      }),
      fieldScore(normalizedId, token, compactToken, {
        exact: 105,
        prefix: 76,
        includes: 50,
      }),
      ...entry.aliases.map((alias) =>
        fieldScore(alias, token, compactToken, {
          exact: 110,
          prefix: 80,
          includes: 55,
        })
      ),
      fieldScore(entry.categoryLabel, token, compactToken, {
        exact: 64,
        prefix: 52,
        includes: 38,
      }),
      ...entry.details.map((detail) =>
        fieldScore(detail, token, compactToken, {
          exact: 52,
          prefix: 40,
          includes: 28,
        })
      )
    );
    if (best === 0) return -1;
    total += best;
  }

  const compactName = entry.name.replace(/[\s_-]+/g, '').toLowerCase();
  const compactId = entry.id.replace(/[\s_-]+/g, '').toLowerCase();
  if (
    compactQuery &&
    (compactQuery === compactName || compactQuery === compactId)
  ) {
    total += 80;
  }
  return total;
};

export const searchToolIndex = (
  entries: ToolSearchEntry[],
  query: string,
  limit = 10
): ToolSearchEntry[] => {
  if (!query.trim() || limit <= 0) return [];
  return entries
    .map((entry, order) => ({
      entry,
      order,
      score: scoreToolSearchEntry(entry, query),
    }))
    .filter((item) => item.score >= 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.order - b.order ||
        a.entry.name.localeCompare(b.entry.name)
    )
    .slice(0, limit)
    .map((item) => item.entry);
};
