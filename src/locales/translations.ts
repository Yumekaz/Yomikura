import { englishReadingInterface, type ReadingInterfaceKey } from "./englishReadingInterface";

export type TranslationKey =
  | "library"
  | "updates"
  | "history"
  | "settings"
  | "downloads"
  | "reading"
  | "plan_to_read"
  | "completed"
  | "downloaded"
  | "auto_delete_read"
  | "infinite_reading"
  | "portable_mode"
  | "opds_feed"
  | "tracker_settings"
  | "extension_health"
  | "high_contrast"
  | "reduce_motion"
  | ReadingInterfaceKey;

const partialTranslations: Record<string, Partial<Record<TranslationKey, string>>> = {
  en: {
    library: "Library",
    updates: "Updates",
    history: "History",
    settings: "Settings",
    downloads: "Downloads",
    reading: "Reading",
    plan_to_read: "Plan to Read",
    completed: "Completed",
    downloaded: "Downloaded",
    auto_delete_read: "Auto-delete read chapters",
    infinite_reading: "Infinite chapter reading (webtoon)",
    portable_mode: "Portable mode (data next to app)",
    opds_feed: "OPDS feed",
    tracker_settings: "Tracker accounts",
    extension_health: "Extension health",
    high_contrast: "High contrast mode",
    reduce_motion: "Reduce motion",
  },
  es: {
    high_contrast: "Modo de alto contraste",
    reduce_motion: "Reducir movimiento",
    library: "Biblioteca",
    updates: "Novedades",
    history: "Historial",
    settings: "Ajustes",
    downloads: "Descargas",
    reading: "Leyendo",
    plan_to_read: "Plan para Leer",
    completed: "Completado",
    downloaded: "Descargado",
    auto_delete_read: "Auto-eliminar capítulos leídos",
  },
  fr: {
    high_contrast: "Mode à contraste élevé",
    reduce_motion: "Réduire les animations",
    library: "Bibliothèque",
    updates: "Mises à jour",
    history: "Historique",
    settings: "Paramètres",
    downloads: "Téléchargements",
    reading: "En cours",
    plan_to_read: "À lire",
    completed: "Terminé",
    downloaded: "Téléchargé",
    auto_delete_read: "Suppression auto des chapitres lus",
  },
  de: {
    high_contrast: "Modus mit hohem Kontrast",
    reduce_motion: "Bewegung reduzieren",
    library: "Bibliothek",
    updates: "Updates",
    history: "Verlauf",
    settings: "Einstellungen",
    downloads: "Downloads",
    reading: "Am Lesen",
    plan_to_read: "Geplant",
    completed: "Abgeschlossen",
    downloaded: "Heruntergeladen",
    auto_delete_read: "Gelesene Kapitel auto-löschen",
  },
  ja: {
    high_contrast: "ハイコントラストモード",
    reduce_motion: "動きを減らす",
    library: "ライブラリ",
    updates: "更新履歴",
    history: "閲覧履歴",
    settings: "設定",
    downloads: "ダウンロード",
    reading: "読書中",
    plan_to_read: "読みたい",
    completed: "完読",
    downloaded: "保存済",
    auto_delete_read: "読了後にキャッシュ削除",
  },
  pt: {
    high_contrast: "Modo de alto contraste",
    reduce_motion: "Reduzir movimento",
    library: "Biblioteca",
    updates: "Atualizações",
    history: "Histórico",
    settings: "Configurações",
    downloads: "Downloads",
    reading: "Lendo",
    plan_to_read: "Planejo Ler",
    completed: "Concluído",
    downloaded: "Baixado",
    auto_delete_read: "Auto-excluir capítulos lidos",
  },
  zh: {
    high_contrast: "高对比度模式",
    reduce_motion: "减少动态效果",
    library: "书架",
    updates: "更新",
    history: "历史",
    settings: "设置",
    downloads: "下载",
    reading: "阅读中",
    plan_to_read: "计划阅读",
    completed: "已完结",
    downloaded: "已下载",
    auto_delete_read: "自动删除已读章节",
  },
  ru: {
    high_contrast: "Режим высокой контрастности",
    reduce_motion: "Уменьшить движение",
    library: "Библиотека",
    updates: "Обновления",
    history: "История",
    settings: "Настройки",
    downloads: "Загрузки",
    reading: "Читаю",
    plan_to_read: "В планах",
    completed: "Прочитано",
    downloaded: "Скачано",
    auto_delete_read: "Автоудаление прочитанных глав",
  },
  it: {
    high_contrast: "Modalità ad alto contrasto",
    reduce_motion: "Riduci movimento",
    library: "Libreria",
    updates: "Aggiornamenti",
    history: "Cronologia",
    settings: "Impostazioni",
    downloads: "Download",
    reading: "In Lettura",
    plan_to_read: "Da Leggere",
    completed: "Completati",
    downloaded: "Scaricati",
    auto_delete_read: "Auto-elimina capitoli letti",
  },
  ko: {
    high_contrast: "고대비 모드",
    reduce_motion: "동작 줄이기",
    library: "라이브러리",
    updates: "최신 업데이트",
    history: "기록",
    settings: "설정",
    downloads: "다운로드",
    reading: "읽는 중",
    plan_to_read: "읽을 예정",
    completed: "읽음 완료",
    downloaded: "다운로드됨",
    auto_delete_read: "읽은 후 다운로드 캐시 자동 삭제",
  },
};

// New keys fall back to English for locales that haven't been fully translated yet.
const EN_BASE = { ...partialTranslations.en, ...englishReadingInterface } as Record<TranslationKey, string>;
export const translations: Record<string, Record<TranslationKey, string>> = Object.fromEntries(
  Object.entries(partialTranslations).map(([lang, dict]) => [
    lang,
    { ...EN_BASE, ...dict },
  ])
);

export function supportedLanguage(value: unknown): string {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(translations, value) ? value : "en";
}

export type MessageValues = Record<string, string | number>;

type ExtraCopy = Partial<Record<TranslationKey, string>>;
const readingLoaders: Record<string, () => Promise<{ default: ExtraCopy }>> = {
  en: () => import("./reading-en"),
  es: () => import("./reading-es"),
  fr: () => import("./reading-fr"),
  de: () => import("./reading-de"),
  ja: () => import("./reading-ja"),
  pt: () => import("./reading-pt"),
  zh: () => import("./reading-zh"),
  ru: () => import("./reading-ru"),
  it: () => import("./reading-it"),
  ko: () => import("./reading-ko"),
};
const readingCopy = new Map<string, ExtraCopy>();
const pendingCopy = new Map<string, Promise<void>>();
const copyListeners = new Set<() => void>();

export function prepareReadingCopy(language: string): Promise<void> | undefined {
  if (!Object.prototype.hasOwnProperty.call(readingLoaders, language) || readingCopy.has(language)) return;
  const pending = pendingCopy.get(language);
  if (pending) return pending;
  const load = readingLoaders[language]().then(({ default: messages }) => {
    readingCopy.set(language, messages);
    copyListeners.forEach((notify) => notify());
  }).catch(async () => { if (language !== "en") await prepareReadingCopy("en"); })
    .finally(() => { pendingCopy.delete(language); });
  pendingCopy.set(language, load);
  return load;
}

export function subscribeReadingCopy(notify: () => void) {
  copyListeners.add(notify);
  return () => { copyListeners.delete(notify); };
}

export function extraReadingCopy(language: string): ExtraCopy | undefined {
  return readingCopy.get(language) ?? readingCopy.get("en");
}

export function translate(language: string, key: TranslationKey, copy?: ExtraCopy, values?: MessageValues): string {
  const message = copy?.[key] ?? translations[language][key] ?? key;
  return values ? message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = values[name];
    return typeof value === "number" ? value.toLocaleString(language) : value ?? placeholder;
  }) : message;
}
