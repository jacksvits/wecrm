// Проектные звуки уведомлений: один набор на проект (загружает админ).
// Грузится один раз после входа и кешируется в модуле: плееры читают URL
// синхронно через getSoundSettings(), тёплый запуск — loadSoundSettings().
import { api } from '../api/client';

export type SoundSettings = { message: string | null; task: string | null; call: string | null };

let cache: SoundSettings | null = null;
let loading: Promise<SoundSettings> | null = null;

export function loadSoundSettings(force = false): Promise<SoundSettings> {
  if (cache && !force) return Promise.resolve(cache);
  if (!loading || force) {
    loading = api.soundSettings
      .get()
      .then((s) => { cache = s; return s; })
      .catch(() => { cache = cache || { message: null, task: null, call: null }; return cache!; });
  }
  return loading;
}

export function getSoundSettings(): SoundSettings | null {
  return cache;
}
