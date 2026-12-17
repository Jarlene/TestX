export type ResourcePhase = 'first' | 'chapter1' | 'chapter2' | 'chapter3';

export type ResourceType = 'image' | 'audio' | 'json';

export interface ResourceManifestEntry {
  readonly key: string;
  readonly path: string;
  readonly type: ResourceType;
  readonly phase: ResourcePhase;
  readonly bytes?: number;
}

export interface ResourceProgress {
  readonly phase: ResourcePhase;
  readonly loaded: number;
  readonly total: number;
  readonly percent: number;
}

export interface ResourceFailure {
  readonly phase: ResourcePhase;
  readonly resourceKey: string;
  readonly message: string;
}

export interface ResourceLoadResult {
  readonly phase: ResourcePhase;
  readonly progress: ResourceProgress;
  readonly failures: readonly ResourceFailure[];
}

export type ResourceFetch = (url: string) => Promise<Response>;

export interface ResourceLoaderOptions {
  readonly manifest: readonly ResourceManifestEntry[];
  readonly baseUrl?: string;
  readonly fetch?: ResourceFetch;
  readonly onProgress?: (progress: ResourceProgress) => void;
}

const EXTERNAL_PATH_PATTERN = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|[\\/]{2})/;
const FALLBACK_BASE_URL = 'https://local.invalid/';

function isExternalPath(path: string, baseUrl: string): boolean {
  const trimmed = path.trim();
  if (EXTERNAL_PATH_PATTERN.test(trimmed) || trimmed.startsWith('\\')) {
    return true;
  }
  try {
    const base = new URL(baseUrl, FALLBACK_BASE_URL);
    return new URL(trimmed, base).origin !== base.origin;
  } catch {
    return true;
  }
}

function resolveUrl(baseUrl: string, path: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readBody(response: Response, type: ResourceType): Promise<unknown> {
  switch (type) {
    case 'image':
      return response.blob();
    case 'audio':
      return response.arrayBuffer();
    case 'json':
      return response.json();
  }
}

export class ResourceLoader {
  private readonly manifest: readonly ResourceManifestEntry[];
  private readonly baseUrl: string;
  private readonly fetchResource: ResourceFetch;
  private readonly onProgress: ((progress: ResourceProgress) => void) | undefined;
  private readonly cache = new Map<string, unknown>();

  constructor(options: ResourceLoaderOptions) {
    this.manifest = options.manifest;
    this.baseUrl = options.baseUrl ?? '/';
    this.fetchResource = options.fetch ?? ((url) => fetch(url));
    this.onProgress = options.onProgress;
  }

  private emit(phase: ResourcePhase, loaded: number, total: number): ResourceProgress {
    const percent = total === 0 ? 100 : Math.round((loaded / total) * 100);
    const progress: ResourceProgress = { phase, loaded, total, percent };
    this.onProgress?.(progress);
    return progress;
  }

  async loadPhase(phase: ResourcePhase): Promise<ResourceLoadResult> {
    const entries = this.manifest.filter((entry) => entry.phase === phase);
    const total = entries.length;
    const failures: ResourceFailure[] = [];

    if (total === 0) {
      return { phase, progress: this.emit(phase, 0, 0), failures };
    }

    let loaded = 0;
    this.emit(phase, loaded, total);

    for (const entry of entries) {
      if (!this.cache.has(entry.key)) {
        if (isExternalPath(entry.path, this.baseUrl)) {
          failures.push({
            phase,
            resourceKey: entry.key,
            message: `External URL rejected: ${entry.path}`,
          });
        } else {
          try {
            const response = await this.fetchResource(resolveUrl(this.baseUrl, entry.path.trim()));
            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`);
            }
            const body = await readBody(response, entry.type);
            this.cache.set(entry.key, body);
          } catch (error) {
            failures.push({ phase, resourceKey: entry.key, message: errorMessage(error) });
          }
        }
      }
      loaded += 1;
      this.emit(phase, loaded, total);
    }

    return {
      phase,
      progress: { phase, loaded, total, percent: 100 },
      failures,
    };
  }

  get<T = unknown>(key: string): T | undefined {
    return this.cache.get(key) as T | undefined;
  }
}
