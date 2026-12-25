// 语言码用于查单、URL 和手选偏好。展示顺序由编辑器、店面菜单和后台说明弹窗共享。
const languages = {
  EN: { label: 'English', tag: 'en' },
  'ZH-HANS': { label: '简体中文', tag: 'zh-Hans' },
  FR: { label: 'Français', tag: 'fr-FR' },
  ES: { label: 'Español', tag: 'es-ES' },
  DE: { label: 'Deutsch', tag: 'de-DE' },
  'PT-BR': { label: 'Português (Brasil)', tag: 'pt-BR' },
  IT: { label: 'Italiano', tag: 'it-IT' },
  ID: { label: 'Bahasa Indonesia', tag: 'id-ID' },
  VI: { label: 'Tiếng Việt', tag: 'vi-VN' },
  TH: { label: 'ไทย', tag: 'th-TH' },
  CS: { label: 'Čeština', tag: 'cs-CZ' },
  DA: { label: 'Dansk', tag: 'da-DK' },
  NL: { label: 'Nederlands', tag: 'nl-NL' },
  FI: { label: 'Suomi', tag: 'fi-FI' },
  JA: { label: '日本語', tag: 'ja-JP' },
  KO: { label: '한국어', tag: 'ko-KR' },
  NO: { label: 'Norsk', tag: 'no-NO' },
  NB: { label: 'Norsk bokmål', tag: 'nb-NO' },
  PL: { label: 'Polski', tag: 'pl-PL' },
  'PT-PT': { label: 'Português (Portugal)', tag: 'pt-PT' },
  SV: { label: 'Svenska', tag: 'sv-SE' },
  TR: { label: 'Türkçe', tag: 'tr-TR' },
}

export type Locale = keyof typeof languages
export const SUPPORTED_LOCALES = Object.keys(languages) as readonly Locale[]
export const LOCALE_STORAGE_KEY = 'bestrack_locale'

export type LocaleOption = {
  code: Locale
  label: string
  shortLabel: string
}

export const localeOptions: LocaleOption[] = SUPPORTED_LOCALES.map((code) => ({
  code,
  label: languages[code].label,
  shortLabel: code,
}))

export function toHtmlLocale(locale: Locale) {
  return languages[locale].tag
}

export function isSupportedLocale(value: string | null | undefined): value is Locale {
  return SUPPORTED_LOCALES.includes(value as Locale)
}

export function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null

  const tag = value.trim().replace(/_/g, '-')
  const canonical = tag.toUpperCase()
  if (isSupportedLocale(canonical)) return canonical

  // URL 和浏览器标签可能带有脚本、地区和 Unicode 扩展，不能只截取前两位。
  let locale: Intl.Locale
  try {
    locale = new Intl.Locale(tag)
  } catch {
    return null
  }
  const { language, script, region } = locale
  if (language === 'zh') {
    if (script) return script === 'Hans' ? 'ZH-HANS' : null
    if (region === 'CN' || region === 'SG' || locale.baseName === 'zh') return 'ZH-HANS'
    return null
  }
  if (language === 'pt') return region === 'PT' ? 'PT-PT' : 'PT-BR'
  const code = language.toUpperCase()
  return isSupportedLocale(code) ? code : null
}

export function resolveInitialLocale(fallbackLocale: Locale = 'EN'): Locale {
  if (typeof window !== 'undefined') {
    const urlLocale = normalizeLocale(new URLSearchParams(window.location.search).get('lang'))
    if (urlLocale) return urlLocale

    try {
      const storedLocale = normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY))
      if (storedLocale) return storedLocale
    } catch {
      // 受限浏览器仍可使用 URL 中的显式语言和宿主提供的默认语言。
    }
  }

  return fallbackLocale
}

export function syncLocaleToUrl(locale: Locale) {
  if (typeof window === 'undefined') return

  const url = new URL(window.location.href)
  url.searchParams.set('lang', locale)
  window.history.replaceState(window.history.state, '', url)
}

export function persistLocale(locale: Locale) {
  if (typeof window === 'undefined') return

  window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
}
