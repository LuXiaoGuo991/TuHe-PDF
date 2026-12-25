/**
 * 将 iframe 内指向本站工具页的链接解析为工具 id；非本站、非工具或带锚点/查询参数异常时返回 null。
 * 支持 `split-pdf.html`、`/zh/split-pdf.html`、`/en/split-pdf` 等形式。
 */
export const resolveWorkbenchToolLink = (
  href: string,
  baseHref: string,
  expectedOrigin: string,
  knownToolIds: ReadonlySet<string>
): string | null => {
  if (!href || href.startsWith('#')) return null;
  try {
    const url = new URL(href, baseHref);
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.origin !== expectedOrigin
    ) {
      return null;
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const lastSegment = segments[segments.length - 1] || '';
    const candidate = lastSegment
      .replace(/\.html$/i, '')
      .trim()
      .toLowerCase();
    return candidate && knownToolIds.has(candidate) ? candidate : null;
  } catch {
    return null;
  }
};
