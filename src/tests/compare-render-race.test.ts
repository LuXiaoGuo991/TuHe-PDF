/**
 * compare-render 上屏渲染竞争回归测试。
 *
 * 覆盖 2026-12-03 修复：同一 canvas 并发 PDF.js render() 触发
 * "Cannot use the same canvas during multiple render() operations"。
 * 修复机制：代际令牌（ctx.renderToken）+ 活跃 RenderTask 登记，
 * 新代际取消旧任务，旧代际迟到直接放弃，被取代一轮不落缓存、不抛错。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';

let mockExtractPageModel: Mock;
let mockComparePageModelsAsync: Mock;
let mockRenderVisualDiff: Mock;
let mockRecognizePageCanvas: Mock;

vi.mock('@/js/i18n/i18n', () => ({
  t: (key: string) => key,
}));

vi.mock('@/js/compare/engine/extract-page-model.ts', () => ({
  extractPageModel: (...args: unknown[]) => mockExtractPageModel(...args),
}));

vi.mock('@/js/compare/engine/compare-page-models.ts', () => ({
  comparePageModelsAsync: (...args: unknown[]) =>
    mockComparePageModelsAsync(...args),
}));

vi.mock('@/js/compare/engine/visual-diff.ts', () => ({
  renderVisualDiff: (...args: unknown[]) => mockRenderVisualDiff(...args),
}));

vi.mock('@/js/compare/engine/ocr-page.ts', () => ({
  recognizePageCanvas: (...args: unknown[]) => mockRecognizePageCanvas(...args),
}));

vi.mock('@/js/compare/engine/text-normalization.ts', () => ({
  isLowQualityExtractedText: () => false,
}));

import {
  renderPage,
  computeComparisonForPair,
  getPageModelCacheKey,
  getRenderScale,
} from '@/js/logic/compare-render';
import { LRUCache } from '@/js/compare/lru-cache';
import type {
  CompareCaches,
  CompareRenderContext,
  ComparePageModel,
} from '@/js/compare/types';

interface ControlledRenderTask {
  promise: Promise<void>;
  cancel: Mock;
  finish: () => void;
  fail: (error: Error) => void;
  cancelled: () => boolean;
}

function createRenderTask(): ControlledRenderTask {
  let resolveFn!: () => void;
  let rejectFn!: (error: Error) => void;
  let cancelled = false;
  const promise = new Promise<void>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    cancel: vi.fn(() => {
      if (cancelled) return;
      cancelled = true;
      const error = new Error(
        'Cannot use the same canvas during multiple render() operations'
      );
      error.name = 'RenderingCancelledException';
      rejectFn(error);
    }),
    finish: () => resolveFn(),
    fail: (error: Error) => rejectFn(error),
    cancelled: () => cancelled,
  };
}

function createModel(pageNumber: number): ComparePageModel {
  return {
    pageNumber,
    width: 100,
    height: 200,
    textItems: [],
    plainText: `page ${pageNumber}`,
    hasText: true,
  } as unknown as ComparePageModel;
}

function createPdfDoc(tasks: ControlledRenderTask[]) {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({
      width: 100 * scale,
      height: 200 * scale,
    }),
    render: vi.fn(() => {
      const task = tasks.shift();
      if (!task) throw new Error('No render task prepared for this call');
      return task;
    }),
  };
  return {
    numPages: 3,
    getPage: vi.fn(async () => page),
    page,
  };
}

function createCaches(): CompareCaches {
  return {
    pageModelCache: new LRUCache(50),
    ocrModelCache: new LRUCache(50),
    comparisonCache: new LRUCache(50),
    comparisonResultsCache: new LRUCache(50),
  } as unknown as CompareCaches;
}

function createContext(token?: number): CompareRenderContext {
  return {
    useOcr: false,
    ocrLanguage: 'eng',
    viewMode: 'side-by-side',
    zoomLevel: 1,
    showLoader: vi.fn(),
    ...(token !== undefined ? { renderToken: token } : {}),
  };
}

/** 清空微任务队列，让 async 链推进到下一个真实挂起点。 */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createCanvas() {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  return canvas;
}

describe('compare-render 上屏渲染竞争', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    mockExtractPageModel = vi.fn(async () => createModel(1));
    mockComparePageModelsAsync = vi.fn(async () => ({
      status: 'identical',
      changes: [],
    }));
    mockRenderVisualDiff = vi.fn(() => ({ identical: true }));
    mockRecognizePageCanvas = vi.fn(async () => createModel(1));
  });

  it('新一轮渲染取消同一 canvas 上未完成的旧任务，旧轮按缺页同构返回且不抛错', async () => {
    const oldTask = createRenderTask();
    const newTask = createRenderTask();
    const doc = createPdfDoc([oldTask, newTask]);
    const canvas = createCanvas();
    const container = document.createElement('div');
    const caches = createCaches();

    const oldModel = createModel(1);
    const newModel = createModel(1);
    mockExtractPageModel
      .mockResolvedValueOnce(oldModel)
      .mockResolvedValueOnce(newModel);

    const oldCall = renderPage(
      doc as never,
      1,
      canvas,
      container,
      'placeholder-1',
      'left',
      caches,
      createContext(1)
    );
    await flush();
    expect(doc.page.render).toHaveBeenCalledTimes(1);

    const newCall = renderPage(
      doc as never,
      1,
      canvas,
      container,
      'placeholder-1',
      'left',
      caches,
      createContext(2)
    );
    await flush();

    expect(oldTask.cancel).toHaveBeenCalledTimes(1);
    const oldResult = await oldCall;
    expect(oldResult).toEqual({ model: null, exists: false });

    newTask.finish();
    const newResult = await newCall;
    expect(newResult.exists).toBe(true);
    expect(newResult.model).toBe(newModel);

    // 被取消的一轮不得写入模型缓存，缓存里只有新一轮的结果。
    const scale = getRenderScale(
      doc.page as never,
      container,
      'side-by-side',
      1
    );
    const cacheKey = getPageModelCacheKey('left', 1, scale);
    expect(caches.pageModelCache.size).toBe(1);
    expect(caches.pageModelCache.get(cacheKey)).toBe(newModel);
  });

  it('旧代际迟到调用直接放弃，不取消、不触碰新一代的渲染', async () => {
    const newTask = createRenderTask();
    const doc = createPdfDoc([newTask]);
    const canvas = createCanvas();
    const container = document.createElement('div');
    const caches = createCaches();

    const newCall = renderPage(
      doc as never,
      1,
      canvas,
      container,
      'placeholder-1',
      'right',
      caches,
      createContext(5)
    );
    await flush();
    const widthBefore = canvas.width;

    // 旧一轮（token 4）的右页此刻才启动：必须立即让位。
    const staleCall = renderPage(
      doc as never,
      1,
      canvas,
      container,
      'placeholder-1',
      'right',
      caches,
      createContext(4)
    );
    const staleResult = await staleCall;
    expect(staleResult).toEqual({ model: null, exists: false });
    expect(newTask.cancel).not.toHaveBeenCalled();
    expect(doc.page.render).toHaveBeenCalledTimes(1);
    expect(canvas.width).toBe(widthBefore);

    newTask.finish();
    const newResult = await newCall;
    expect(newResult.exists).toBe(true);
  });

  it('正常单轮渲染行为不变：完成、落缓存、登记清理，可再次渲染', async () => {
    const taskA = createRenderTask();
    const taskB = createRenderTask();
    const doc = createPdfDoc([taskA, taskB]);
    const canvas = createCanvas();
    const container = document.createElement('div');
    const caches = createCaches();

    const callA = renderPage(
      doc as never,
      1,
      canvas,
      container,
      'placeholder-1',
      'left',
      caches,
      createContext(1)
    );
    await flush();
    taskA.finish();
    const resultA = await callA;
    expect(resultA.exists).toBe(true);
    expect(taskA.cancel).not.toHaveBeenCalled();

    const callB = renderPage(
      doc as never,
      2,
      canvas,
      container,
      'placeholder-1',
      'left',
      caches,
      createContext(2)
    );
    await flush();
    taskB.finish();
    const resultB = await callB;
    expect(resultB.exists).toBe(true);
    expect(taskB.cancel).not.toHaveBeenCalled();
    expect(caches.pageModelCache.size).toBe(2);
  });

  it('真实渲染错误（非取消）仍向外抛出', async () => {
    const task = createRenderTask();
    const doc = createPdfDoc([task]);
    const canvas = createCanvas();
    const caches = createCaches();

    const call = renderPage(
      doc as never,
      1,
      canvas,
      document.createElement('div'),
      'placeholder-1',
      'left',
      caches,
      createContext(1)
    );
    await flush();
    task.fail(new Error('render failed'));
    await expect(call).rejects.toThrow('render failed');
    expect(caches.pageModelCache.size).toBe(0);
  });

  it('双侧均无模型时不再执行视觉差异绘制（被取代一轮的 canvas 可能正被重画）', async () => {
    const canvasL = createCanvas();
    const canvasR = createCanvas();
    const diffCanvas = createCanvas();
    const container = document.createElement('div');

    await computeComparisonForPair(
      null,
      null,
      { pairIndex: 0, leftPageNumber: null, rightPageNumber: null } as never,
      createCaches(),
      createContext(),
      {
        renderTargets: {
          left: {
            canvas: canvasL,
            container,
            placeholderId: 'placeholder-1',
          },
          right: {
            canvas: canvasR,
            container,
            placeholderId: 'placeholder-2',
          },
          diffCanvas,
        },
      }
    );

    expect(mockRenderVisualDiff).not.toHaveBeenCalled();
  });
});
