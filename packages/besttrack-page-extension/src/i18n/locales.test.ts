import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LOCALE_STORAGE_KEY,
  localeOptions,
  normalizeLocale,
  persistLocale,
  resolveInitialLocale,
  syncLocaleToUrl,
  SUPPORTED_LOCALES,
  toHtmlLocale,
} from './locales'

describe('locale helpers', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })

  it('exposes the supported locale list for the tracking page', () => {
    expect(SUPPORTED_LOCALES).toEqual([
      'EN',
      'ZH-HANS',
      'FR',
      'ES',
      'DE',
      'PT-BR',
      'IT',
      'ID',
      'VI',
      'TH',
      'CS',
      'DA',
      'NL',
      'FI',
      'JA',
      'KO',
      'NO',
      'NB',
      'PL',
      'PT-PT',
      'SV',
      'TR',
    ])
    expect(localeOptions.map(({ code }) => code)).toEqual(SUPPORTED_LOCALES)
    expect(new Set(localeOptions.map(({ label }) => label)).size).toBe(22)
    expect(LOCALE_STORAGE_KEY).toBe('bestrack_locale')
  })

  it('normalizes browser and url locale aliases', () => {
    expect(normalizeLocale('zh')).toBe('ZH-HANS')
    expect(normalizeLocale('zh-hans')).toBe('ZH-HANS')
    expect(normalizeLocale('zh-CN')).toBe('ZH-HANS')
    expect(normalizeLocale('zh-SG')).toBe('ZH-HANS')
    expect(normalizeLocale('zh-Hans-CN')).toBe('ZH-HANS')
    for (const tag of ['zh-TW', 'zh-Hant', 'zh-HK', 'zh-MO', 'zh-Hant-CN', 'ZH-HANT']) {
      expect(normalizeLocale(tag)).toBeNull()
    }
    expect(normalizeLocale('zh_Hans_HK')).toBe('ZH-HANS')
    expect(normalizeLocale('pt-PT-u-nu-latn')).toBe('PT-PT')
    expect(normalizeLocale(' pt_pt ')).toBe('PT-PT')
    expect(normalizeLocale('no-NO')).toBe('NO')
    expect(normalizeLocale('nb-NO')).toBe('NB')
    expect(normalizeLocale('nn-NO')).toBeNull()
    expect(normalizeLocale('not a tag')).toBeNull()
    expect(normalizeLocale('en-GB')).toBe('EN')
    expect(normalizeLocale('fr-CA')).toBe('FR')
    expect(normalizeLocale('es-MX')).toBe('ES')
    expect(normalizeLocale('de-DE')).toBe('DE')
    expect(normalizeLocale('pt')).toBe('PT-BR')
    expect(normalizeLocale('pt-br')).toBe('PT-BR')
    expect(normalizeLocale('it-IT')).toBe('IT')
    expect(normalizeLocale('id-ID')).toBe('ID')
    expect(normalizeLocale('vi-VN')).toBe('VI')
    expect(normalizeLocale('th-TH')).toBe('TH')
  })

  it.each(SUPPORTED_LOCALES)('round-trips the browser tag and query code for %s', (code) => {
    expect(normalizeLocale(toHtmlLocale(code))).toBe(code)
    expect(normalizeLocale(code)).toBe(code)
  })

  it('falls back to english when no locale is available', () => {
    expect(resolveInitialLocale()).toBe('EN')
  })

  it('defaults to english instead of browser language when url and storage are empty', () => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: {
          search: '',
        },
        localStorage: {
          getItem: () => null,
        },
        navigator: {
          language: 'zh-CN',
        },
      },
    })

    expect(resolveInitialLocale()).toBe('EN')
  })

  it('maps canonical keys to standard browser language tags', () => {
    expect(toHtmlLocale('EN')).toBe('en')
    expect(toHtmlLocale('ZH-HANS')).toBe('zh-Hans')
    expect(toHtmlLocale('PT-BR')).toBe('pt-BR')
  })

  it('uses the host fallback after URL and stored language preferences', () => {
    const browser = { location: { search: '' }, localStorage: { getItem: vi.fn((): string | null => null) } }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: browser })
    expect(resolveInitialLocale('FR')).toBe('FR')
    browser.localStorage.getItem.mockReturnValue('de-DE')
    expect(resolveInitialLocale('FR')).toBe('DE')
    browser.location.search = '?lang=es-MX'
    expect(resolveInitialLocale('FR')).toBe('ES')
    browser.location.search = '?lang=unsupported'
    expect(resolveInitialLocale('FR')).toBe('DE')
  })

  it('keeps URL and fallback preferences available when storage is blocked', () => {
    const browser = { location: { search: '' }, get localStorage(): never { throw new Error('blocked') } }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: browser })
    expect(resolveInitialLocale('FR')).toBe('FR')
    browser.location.search = '?lang=DE'
    expect(resolveInitialLocale('FR')).toBe('DE')
  })

  it('persists and syncs canonical uppercase locale keys', () => {
    const storage = { getItem: () => null, setItem: vi.fn() }
    const replaceState = vi.fn()
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: {
          href: 'https://example.com/track/page?shop=demo',
        },
        history: { state: null, replaceState },
        localStorage: storage,
      },
    })

    persistLocale('PT-BR')
    syncLocaleToUrl('PT-BR')

    expect(storage.setItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'PT-BR')
    expect(replaceState).toHaveBeenCalledWith(null, '', expect.any(URL))
    expect(replaceState.mock.calls[0][2].toString()).toBe(
      'https://example.com/track/page?shop=demo&lang=PT-BR',
    )
  })
})
