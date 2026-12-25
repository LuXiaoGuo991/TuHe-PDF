import { describe, expect, it } from 'vitest';
import {
  buildToolSearchIndex,
  searchToolIndex,
  type SearchCatalogCategory,
} from '../js/workbench-tool-search';

const categories: SearchCatalogCategory[] = [
  {
    name: 'Popular Tools',
    tools: [
      {
        id: 'merge-pdf',
        name: 'Merge PDF',
        subtitle: 'Combine multiple PDFs into one file.',
        icon: 'ph-browsers',
        href: '/merge-pdf.html',
      },
    ],
  },
  {
    name: 'Organize & Manage',
    tools: [
      {
        id: 'merge-pdf',
        name: 'Merge PDF',
        subtitle: 'Combine multiple PDFs.',
        icon: 'ph-browsers',
        href: '/merge-pdf.html',
      },
      {
        id: 'split-pdf',
        name: 'Split PDF',
        subtitle: 'Extract a range of pages from a PDF.',
        icon: 'ph-scissors',
        href: '/split-pdf.html',
      },
    ],
  },
  {
    name: 'Convert from PDF',
    tools: [
      {
        id: 'pdf-to-png',
        name: 'PDF to PNG',
        subtitle: 'Convert PDF pages into PNG images.',
        icon: 'ph-file-png',
        href: '/pdf-to-png.html',
      },
      {
        id: 'disabled-tool',
        name: 'Disabled Tool',
        subtitle: 'Should never appear.',
        icon: 'ph-x',
        href: '/disabled-tool.html',
      },
    ],
  },
];

const translations: Record<string, { name: string; subtitle: string }> = {
  'merge-pdf': { name: '合并 PDF', subtitle: '将多个 PDF 合并为一个文件。' },
  'split-pdf': { name: '拆分 PDF', subtitle: '从 PDF 中提取指定页码范围。' },
  'pdf-to-png': {
    name: 'PDF 转 PNG',
    subtitle: '把 PDF 页面转换为 PNG 图片。',
  },
};

const index = buildToolSearchIndex(categories, {
  translateToolName: (tool) => translations[tool.id]?.name || tool.name,
  translateToolSubtitle: (tool) =>
    translations[tool.id]?.subtitle || tool.subtitle || '',
  translateCategoryName: (category) =>
    (
      ({
        'Popular Tools': '热门工具',
        'Organize & Manage': '组织与管理',
        'Convert from PDF': '从 PDF 转换',
      }) as Record<string, string>
    )[category.name] || category.name,
  isToolDisabled: (id) => id === 'disabled-tool',
});

describe('workbench home full tool search', () => {
  it('deduplicates cross-category entries and prefers a specific category', () => {
    expect(index).toHaveLength(3);
    const merge = index.find((item) => item.id === 'merge-pdf')!;
    expect(merge.category).toBe('Organize & Manage');
    expect(merge.categoryLabel).toBe('组织与管理');
    expect(index.some((item) => item.id === 'disabled-tool')).toBe(false);
  });

  it('matches Chinese and English names, descriptions, categories and slugs', () => {
    expect(searchToolIndex(index, '合并')[0]?.id).toBe('merge-pdf');
    expect(searchToolIndex(index, 'Merge PDF')[0]?.id).toBe('merge-pdf');
    expect(searchToolIndex(index, 'mergepdf')[0]?.id).toBe('merge-pdf');
    expect(searchToolIndex(index, 'pdf-to-png')[0]?.id).toBe('pdf-to-png');
    expect(searchToolIndex(index, 'png 图片')[0]?.id).toBe('pdf-to-png');
    expect(searchToolIndex(index, '指定页码')[0]?.id).toBe('split-pdf');
    expect(searchToolIndex(index, '组织与管理')[0]?.id).toBe('merge-pdf');
    expect(searchToolIndex(index, 'Convert from PDF')[0]?.id).toBe(
      'pdf-to-png'
    );
  });

  it('ranks exact/name matches ahead of category-only matches and supports limit', () => {
    const results = searchToolIndex(index, 'PDF', 2);
    expect(results).toHaveLength(2);
    expect(results.map((item) => item.id)).toContain('pdf-to-png');
    expect(searchToolIndex(index, 'pdf', 1)).toHaveLength(1);
  });

  it('returns empty results for blank or unmatched queries without throwing', () => {
    expect(searchToolIndex(index, '   ')).toEqual([]);
    expect(searchToolIndex(index, '绝对不存在的工具xyz')).toEqual([]);
  });
});
