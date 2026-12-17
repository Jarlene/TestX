import { describe, expect, it, vi } from 'vitest';
import { ResourceLoader } from '../../../src/platform/resources';
import type {
  ResourceLoadResult,
  ResourceManifestEntry,
  ResourceProgress,
} from '../../../src/platform/resources';

const BASE_URL = 'https://game.local/';

function createProgressRecorder(): {
  events: ResourceProgress[];
  onProgress: (progress: ResourceProgress) => void;
} {
  const events: ResourceProgress[] = [];
  return {
    events,
    onProgress: (progress) => {
      events.push(progress);
    },
  };
}

describe('ResourceLoader 正常加载与进度', () => {
  it('按 phase 加载并缓存各类型资源，进度 loaded/total 从 0 单调到 100%', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
        bytes: 6,
      },
      {
        key: 'sfx.launch',
        path: 'assets/audio/sfx-launch.wav',
        type: 'audio',
        phase: 'first',
        bytes: 4,
      },
      {
        key: 'level.1-1',
        path: 'assets/data/1-1.json',
        type: 'json',
        phase: 'first',
        bytes: 21,
      },
    ];
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      switch (url) {
        case 'https://game.local/assets/images/ui-logo.svg':
          return new Response('<svg/>', { status: 200 });
        case 'https://game.local/assets/audio/sfx-launch.wav':
          return new Response(new Uint8Array([0, 1, 2, 3]), { status: 200 });
        case 'https://game.local/assets/data/1-1.json':
          return new Response('{"chapterId":"1-1"}', { status: 200 });
        default:
          throw new Error(`unexpected url: ${url}`);
      }
    });
    const recorder = createProgressRecorder();
    const loader = new ResourceLoader({
      manifest,
      baseUrl: BASE_URL,
      fetch: fetchMock,
      onProgress: recorder.onProgress,
    });

    const result: ResourceLoadResult = await loader.loadPhase('first');

    expect(result.phase).toBe('first');
    expect(result.failures).toEqual([]);
    expect(result.progress).toEqual({ phase: 'first', loaded: 3, total: 3, percent: 100 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
      expect.arrayContaining([
        'https://game.local/assets/images/ui-logo.svg',
        'https://game.local/assets/audio/sfx-launch.wav',
        'https://game.local/assets/data/1-1.json',
      ]),
    );

    expect(recorder.events).toEqual([
      { phase: 'first', loaded: 0, total: 3, percent: 0 },
      { phase: 'first', loaded: 1, total: 3, percent: 33 },
      { phase: 'first', loaded: 2, total: 3, percent: 67 },
      { phase: 'first', loaded: 3, total: 3, percent: 100 },
    ]);

    const image = loader.get<Blob>('ui.logo');
    expect(image).toBeInstanceOf(Blob);
    expect(image?.size).toBe(6);
    expect(await image?.text()).toBe('<svg/>');

    const audio = loader.get<ArrayBuffer>('sfx.launch');
    expect(audio).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(audio ?? new ArrayBuffer(0)))).toEqual([0, 1, 2, 3]);

    expect(loader.get('level.1-1')).toEqual({ chapterId: '1-1' });
    expect(loader.get('missing.key')).toBeUndefined();
  });
});

describe('ResourceLoader 边界行为', () => {
  it('phase 资源数为 0 时进度直接为 100% 且不发起请求', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
    ];
    const fetchMock = vi.fn(async (_url: string): Promise<Response> => {
      void _url;
      return new Response('unused');
    });
    const recorder = createProgressRecorder();
    const loader = new ResourceLoader({
      manifest,
      baseUrl: BASE_URL,
      fetch: fetchMock,
      onProgress: recorder.onProgress,
    });

    const result = await loader.loadPhase('chapter2');

    expect(result.phase).toBe('chapter2');
    expect(result.failures).toEqual([]);
    expect(result.progress).toEqual({ phase: 'chapter2', loaded: 0, total: 0, percent: 100 });
    expect(recorder.events).toEqual([{ phase: 'chapter2', loaded: 0, total: 0, percent: 100 }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('重试只重新请求失败项，已成功资源命中缓存不重复请求', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'level.1-1',
        path: 'assets/data/1-1.json',
        type: 'json',
        phase: 'first',
      },
    ];
    let levelAttempt = 0;
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url === 'https://game.local/assets/images/ui-logo.svg') {
        return new Response('<svg/>', { status: 200 });
      }
      if (url === 'https://game.local/assets/data/1-1.json') {
        levelAttempt += 1;
        if (levelAttempt === 1) {
          throw new Error('temporary timeout');
        }
        return new Response('{"chapterId":"1-1"}', { status: 200 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    const loader = new ResourceLoader({ manifest, baseUrl: BASE_URL, fetch: fetchMock });

    const first = await loader.loadPhase('first');

    expect(first.failures).toEqual([
      { phase: 'first', resourceKey: 'level.1-1', message: 'temporary timeout' },
    ]);
    expect(loader.get<Blob>('ui.logo')).toBeInstanceOf(Blob);
    expect(loader.get('level.1-1')).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const retry = await loader.loadPhase('first');

    expect(retry.failures).toEqual([]);
    expect(retry.progress).toEqual({ phase: 'first', loaded: 2, total: 2, percent: 100 });
    expect(loader.get('level.1-1')).toEqual({ chapterId: '1-1' });

    const fetchedUrls = fetchMock.mock.calls.map(([url]) => url);
    expect(fetchedUrls.filter((url) => url.endsWith('ui-logo.svg'))).toHaveLength(1);
    expect(fetchedUrls.filter((url) => url.endsWith('1-1.json'))).toHaveLength(2);
  });

  it('章节按 phase 懒加载，未请求 phase 不发起请求且缓存不可见', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'audio.bgm.level',
        path: 'assets/audio/audio-bgm-level.mp3',
        type: 'audio',
        phase: 'chapter1',
      },
      {
        key: 'audio.bgm.chapter2',
        path: 'assets/audio/audio-bgm-chapter2.mp3',
        type: 'audio',
        phase: 'chapter2',
      },
    ];
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url.endsWith('.svg')) {
        return new Response('<svg/>', { status: 200 });
      }
      if (url.endsWith('.mp3')) {
        return new Response(new Uint8Array([9, 8, 7]), { status: 200 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    const loader = new ResourceLoader({ manifest, baseUrl: BASE_URL, fetch: fetchMock });

    const firstResult = await loader.loadPhase('first');

    expect(firstResult.progress).toEqual({ phase: 'first', loaded: 1, total: 1, percent: 100 });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://game.local/assets/images/ui-logo.svg',
    ]);
    expect(loader.get('audio.bgm.level')).toBeUndefined();
    expect(loader.get('audio.bgm.chapter2')).toBeUndefined();

    const chapterResult = await loader.loadPhase('chapter1');

    expect(chapterResult.progress).toEqual({
      phase: 'chapter1',
      loaded: 1,
      total: 1,
      percent: 100,
    });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://game.local/assets/images/ui-logo.svg',
      'https://game.local/assets/audio/audio-bgm-level.mp3',
    ]);

    const bgm = loader.get<ArrayBuffer>('audio.bgm.level');
    expect(bgm).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(bgm ?? new ArrayBuffer(0)))).toEqual([9, 8, 7]);
    expect(loader.get('audio.bgm.chapter2')).toBeUndefined();
  });
});

describe('ResourceLoader 异常处理', () => {
  it('单项失败携带 phase/resourceKey/message，且不影响同 phase 其他资源', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'broken.http',
        path: 'assets/images/missing.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'broken.network',
        path: 'assets/audio/broken.wav',
        type: 'audio',
        phase: 'first',
      },
    ];
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url.endsWith('ui-logo.svg')) {
        return new Response('<svg/>', { status: 200 });
      }
      if (url.endsWith('missing.svg')) {
        return new Response(null, { status: 404 });
      }
      if (url.endsWith('broken.wav')) {
        throw new Error('network down');
      }
      throw new Error(`unexpected url: ${url}`);
    });
    const loader = new ResourceLoader({ manifest, baseUrl: BASE_URL, fetch: fetchMock });

    const result = await loader.loadPhase('first');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.failures).toHaveLength(2);
    expect(result.failures).toEqual(
      expect.arrayContaining([
        { phase: 'first', resourceKey: 'broken.http', message: 'HTTP 404' },
        { phase: 'first', resourceKey: 'broken.network', message: 'network down' },
      ]),
    );
    expect(result.progress).toEqual({ phase: 'first', loaded: 3, total: 3, percent: 100 });
    expect(loader.get<Blob>('ui.logo')).toBeInstanceOf(Blob);
    expect(loader.get('broken.http')).toBeUndefined();
    expect(loader.get('broken.network')).toBeUndefined();
  });

  it('外部 URL 被拒绝且不发起外部请求', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'evil.https',
        path: 'https://evil.example/a.png',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'evil.protocolRelative',
        path: '//cdn.example/b.wav',
        type: 'audio',
        phase: 'first',
      },
    ];
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url === 'https://game.local/assets/images/ui-logo.svg') {
        return new Response('<svg/>', { status: 200 });
      }
      throw new Error(`external request forbidden: ${url}`);
    });
    const loader = new ResourceLoader({ manifest, baseUrl: BASE_URL, fetch: fetchMock });

    const result = await loader.loadPhase('first');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://game.local/assets/images/ui-logo.svg',
    ]);
    expect(result.failures).toHaveLength(2);
    expect(result.failures).toEqual(
      expect.arrayContaining([
        {
          phase: 'first',
          resourceKey: 'evil.https',
          message: 'External URL rejected: https://evil.example/a.png',
        },
        {
          phase: 'first',
          resourceKey: 'evil.protocolRelative',
          message: 'External URL rejected: //cdn.example/b.wav',
        },
      ]),
    );
    expect(result.progress).toEqual({ phase: 'first', loaded: 3, total: 3, percent: 100 });
    expect(loader.get<Blob>('ui.logo')).toBeInstanceOf(Blob);
    expect(loader.get('evil.https')).toBeUndefined();
    expect(loader.get('evil.protocolRelative')).toBeUndefined();
  });

  it('外部 URL 变体（反斜杠协议相对、前导空白、内嵌空白 scheme）被拒绝且不发起请求', async () => {
    const manifest: ResourceManifestEntry[] = [
      {
        key: 'ui.logo',
        path: 'assets/images/ui-logo.svg',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'evil.backslash',
        path: '/\\evil.example/c.png',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'evil.leadingSpace',
        path: ' https://evil.example/d.png',
        type: 'image',
        phase: 'first',
      },
      {
        key: 'evil.tabScheme',
        path: 'ht\ttps://evil.example/e.json',
        type: 'json',
        phase: 'first',
      },
    ];
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      if (url === 'https://game.local/assets/images/ui-logo.svg') {
        return new Response('<svg/>', { status: 200 });
      }
      throw new Error(`external request forbidden: ${url}`);
    });
    const loader = new ResourceLoader({ manifest, baseUrl: BASE_URL, fetch: fetchMock });

    const result = await loader.loadPhase('first');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://game.local/assets/images/ui-logo.svg',
    ]);
    expect(result.failures).toEqual([
      {
        phase: 'first',
        resourceKey: 'evil.backslash',
        message: 'External URL rejected: /\\evil.example/c.png',
      },
      {
        phase: 'first',
        resourceKey: 'evil.leadingSpace',
        message: 'External URL rejected:  https://evil.example/d.png',
      },
      {
        phase: 'first',
        resourceKey: 'evil.tabScheme',
        message: 'External URL rejected: ht\ttps://evil.example/e.json',
      },
    ]);
    expect(result.progress).toEqual({ phase: 'first', loaded: 4, total: 4, percent: 100 });
    expect(loader.get<Blob>('ui.logo')).toBeInstanceOf(Blob);
    expect(loader.get('evil.backslash')).toBeUndefined();
    expect(loader.get('evil.leadingSpace')).toBeUndefined();
    expect(loader.get('evil.tabScheme')).toBeUndefined();
  });
});
