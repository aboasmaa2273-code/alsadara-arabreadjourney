let memoryAuthToken: string | null = null;

interface ClientCacheEntry {
  data: unknown;
  cachedAt: number;
  tokenKey: string;
}

const clientGetCache = new Map<string, ClientCacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();
const DEFAULT_CACHE_TTL_MS = 25_000;

function cacheKeyFor(url: string): string {
  return `${memoryAuthToken ? 'auth' : 'anon'}::${url}`;
}

export function setAuthToken(token: string | null): void {
  if (memoryAuthToken !== token) {
    clientGetCache.clear();
    inFlightGets.clear();
  }
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    clientGetCache.clear();
    return;
  }
  for (const key of clientGetCache.keys()) {
    const [, url = ''] = key.split('::');
    if (url.startsWith(prefix)) {
      clientGetCache.delete(key);
    }
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const method = (options.method || 'GET').toUpperCase();
  const maxAttempts = method === 'GET' ? 2 : 1;

  const exec = async (): Promise<T> => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(url, { ...options, headers, signal: controller.signal });
        window.clearTimeout(timer);
        const text = await res.text();
        let data: unknown = {};
        let parseFailed = false;
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          parseFailed = true;
          data = { error: 'استجابة غير متوقعة من الخادم.' };
        }

        if (!res.ok) {
          const errObj = data as { error?: string };
          throw new Error(errObj.error || `حدث خطأ غير متوقع (${res.status})`);
        }

        if (parseFailed) {
          throw new Error('استجابة غير متوقعة من الخادم.');
        }

        if (method === 'GET') {
          const tokenKey = memoryAuthToken || '';
          clientGetCache.set(cacheKeyFor(url), { data, cachedAt: Date.now(), tokenKey });
        }

        return data as T;
      } catch (err) {
        window.clearTimeout(timer);
        lastError = err;
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (attempt < maxAttempts && (isAbort || err instanceof TypeError)) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        if (isAbort) {
          throw new Error('استغرق الاتصال بالشبكة وقتًا طويلًا؛ يرجى المحاولة مرة أخرى.');
        }
        throw err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('تعذر الاتصال بالخادم.');
  };

  if (method === 'GET' && !options.signal) {
    const key = cacheKeyFor(url);
    const existing = inFlightGets.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = exec().finally(() => {
      inFlightGets.delete(key);
    });
    inFlightGets.set(key, promise);
    return promise;
  }

  return exec();
}

export function getCachedApiResponse<T>(url: string, maxAgeMs = DEFAULT_CACHE_TTL_MS): T | null {
  const entry = clientGetCache.get(cacheKeyFor(url));
  if (!entry) return null;
  if (entry.tokenKey !== (memoryAuthToken || '')) return null;
  if (Date.now() - entry.cachedAt > maxAgeMs) return null;
  return entry.data as T;
}

export async function apiFetchCached<T>(
  url: string,
  options?: {
    ttlMs?: number;
    onFreshData?: (data: T) => void;
  }
): Promise<T> {
  const ttlMs = options?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const cached = getCachedApiResponse<T>(url, ttlMs);
  if (cached) {
    if (options?.onFreshData) {
      apiFetch<T>(url)
        .then((fresh) => {
          options.onFreshData?.(fresh);
        })
        .catch(() => {});
    }
    return cached;
  }
  return apiFetch<T>(url);
}

export function prefetchApi(url: string, ttlMs = DEFAULT_CACHE_TTL_MS): void {
  if (getCachedApiResponse(url, ttlMs)) return;
  apiFetch(url).catch(() => {});
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getStoryStageLabel(stage?: string): { label: string; colorClass: string } {
  switch (stage) {
    case 'reading':
      return { label: 'قيد القراءة', colorClass: 'text-sky-700' };
    case 'read_completed':
      return { label: 'أكمل القراءة', colorClass: 'text-indigo-700' };
    case 'questions_completed':
      return { label: 'أكمل الأسئلة', colorClass: 'text-amber-700' };
    case 'summary_completed':
    case 'completed':
      return { label: 'مكتملة', colorClass: 'text-emerald-700' };
    default:
      return { label: 'لم يبدأ', colorClass: 'text-slate-500' };
  }
}

export const QUESTION_TYPE_LABELS: Record<string, string> = {
  mcq: 'اختيار من متعدد',
  open: 'سؤال مفتوح',
  main_idea: 'تحديد الفكرة الرئيسة',
  sub_idea: 'تحديد الفكرة الفرعية',
  context_meaning: 'استنتاج معنى من السياق',
  interpret_stance: 'تفسير موقف',
  analyze_character: 'تحليل شخصية',
  analyze_event: 'تحليل حدث',
  cause_effect: 'تحديد السبب والنتيجة',
  text_evidence: 'اختيار دليل من النص',
  opinion: 'إبداء الرأي',
  justify_opinion: 'تبرير الرأي',
  critique: 'نقد موقف أو فكرة',
  real_life_link: 'الربط بالحياة الواقعية',
  compare: 'مقارنة بين شخصيتين أو موقفين',
  order_events: 'ترتيب الأحداث',
  predict_ending: 'توقع نهاية',
  propose_ending: 'اقتراح نهاية مختلفة',
  value_learned: 'تحديد قيمة مستفادة',
  discover_vocab: 'اكتشاف مفردة جديدة',
  use_vocab_sentence: 'توظيف المفردة في جملة',
  creative_thinking: 'التفكير الإبداعي',
};
