import { describe, expect, it, vi } from 'vitest'
import {
  HELLOS, firstName, glyphs, helloFor, isRightToLeft, localHello, pickHello, revealTimeline, TALL_SCRIPTS,
} from './greeting'

describe('the hello list', () => {
  it('marks exactly the Latin and Cyrillic words for the Caveat script font', () => {
    const latinOrCyrillic = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{M} ]+$/u
    for (const h of HELLOS) expect(h.script === true, `${h.language} ${h.word}`).toBe(latinOrCyrillic.test(h.word))
    expect(HELLOS.filter((h) => h.script).map((h) => h.lang)).toEqual(
      ['en', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'tr', 'sw', 'zu', 'vi', 'id', 'ms', 'fil'],
    )
  })

  it('holds 30 entries, each with a word, a BCP-47 lang, an English language name and a respelling', () => {
    expect(HELLOS).toHaveLength(30)
    for (const h of HELLOS) {
      expect(h.word.trim()).toBe(h.word)
      expect(h.word.length).toBeGreaterThan(0)
      expect(h.lang).toMatch(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/)
      expect(h.language).toMatch(/^[A-Z]/)
      expect(h.respelling).toMatch(/[A-Z]/) // the stressed syllable in caps
    }
    expect(new Set(HELLOS.map((h) => h.lang)).size).toBe(30)
  })

  it('represents the Asian languages the design names', () => {
    const names = HELLOS.map((h) => h.language)
    for (const n of ['Japanese', 'Korean', 'Mandarin Chinese', 'Cantonese', 'Thai', 'Vietnamese', 'Hindi', 'Bengali', 'Tamil',
      'Indonesian', 'Malay', 'Filipino', 'Khmer', 'Lao', 'Burmese', 'Nepali']) expect(names).toContain(n)
  })

  it('romanizes words in other scripts, and only gives a respelling for Latin ones', () => {
    for (const h of HELLOS) {
      const latin = /^[\p{Script=Latin}\s]+$/u.test(h.word)
      if (latin) expect(h.romanized).toBeUndefined()
      else expect(h.romanized).toBeTruthy()
    }
    expect(helloFor('ja')?.romanized).toBe('konnichiwa')
    expect(helloFor('zh-Hans')?.romanized).toBe('nǐ hǎo')
    expect(helloFor('th')?.romanized).toBe('sà-wàt-dii')
  })

  it('stresses and spells the reviewed entries as checked', () => {
    expect(helloFor('fil')?.respelling).toBe('koo-moos-TAH')
    expect(helloFor('th')?.respelling).toBe('sa-wat-DEE')
    expect(helloFor('bn')).toMatchObject({ respelling: 'NOH-mosh-kar', romanized: 'nômoskar' })
    expect(helloFor('km')?.respelling).toBe('soo-uhs-DEY')
    expect(helloFor('yue-Hant-HK')).toMatchObject({ word: '你好', language: 'Cantonese', romanized: 'nei5 hou2' })
    expect(helloFor('ar')).toMatchObject({ word: 'مرحبًا', romanized: 'marḥaban' })
  })
})

describe('pickHello', () => {
  it('never repeats the previous pick, nor its word under another language', () => {
    for (const h of HELLOS) {
      for (let i = 0; i < 40; i++) {
        const next = pickHello(h.lang, () => i / 40)
        expect(next.lang).not.toBe(h.lang)
        expect(next.word).not.toBe(h.word)
      }
    }
  })

  it('returns the word, its lang and its language', () => {
    const h = pickHello(undefined, () => 0)
    expect(h).toMatchObject({ word: expect.any(String), lang: expect.any(String), language: expect.any(String) })
  })

  it('leaves English out for an English speaker, as there is nothing to translate', () => {
    const picks = Array.from({ length: 30 }, (_, i) => pickHello(undefined, () => i / 30, 'en-GB').lang)
    expect(picks).not.toContain('en')
    const any = Array.from({ length: 30 }, (_, i) => pickHello(undefined, () => i / 30, 'es-ES').lang)
    expect(any).toContain('en')
  })
})

describe('firstName', () => {
  it('takes the first word of the profile name, else the login', () => {
    expect(firstName('Rowan  de Vries', 'rowan-dev')).toBe('Rowan')
    expect(firstName('  ', 'rowan-dev')).toBe('rowan-dev')
    expect(firstName(null, 'rowan-dev')).toBe('rowan-dev')
  })
})

describe('localHello', () => {
  it("finds the user's own hello by primary language subtag", () => {
    expect(localHello('es-MX')).toMatchObject({ word: 'Hola', lang: 'es' })
    expect(localHello('th-TH').word).toBe('สวัสดี')
    expect(localHello('en-US').word).toBe('Hello')
  })

  it('falls back to English for an unknown or missing language', () => {
    expect(localHello('xx').word).toBe('Hello')
    expect(localHello('').word).toBe('Hello')
    expect(localHello(undefined).word).toBe('Hello')
  })

  it('prefers an exact tag, so Hong Kong, Macau and yue get Cantonese', () => {
    expect(localHello('zh-HK').language).toBe('Cantonese')
    expect(localHello('zh-Hant-HK').language).toBe('Cantonese')
    expect(localHello('zh-MO').language).toBe('Cantonese')
    expect(localHello('yue').language).toBe('Cantonese')
    expect(localHello('yue-Hant-HK').language).toBe('Cantonese')
    expect(localHello('zh-TW').language).toBe('Mandarin Chinese')
    expect(localHello('zh-CN').language).toBe('Mandarin Chinese')
  })
})

describe('glyphs', () => {
  it('splits by grapheme, keeping Thai vowels and tone marks with their consonant', () => {
    expect(glyphs('สวัสดี', 'th')).toEqual(['ส', 'วั', 'ส', 'ดี'])
  })

  it('keeps Hindi conjuncts and vowel signs whole', () => {
    const parts = glyphs('नमस्ते', 'hi')
    expect(parts.join('')).toBe('नमस्ते')
    expect(parts[0]).toBe('न')
    // No part starts with a combining mark or a virama.
    for (const p of parts) expect(p).not.toMatch(/^[ा-्]/)
  })

  it('moves joined and right-to-left scripts as one piece', () => {
    expect(glyphs('مرحبًا', 'ar')).toEqual(['مرحبًا'])
    expect(glyphs('שלום', 'he')).toEqual(['שלום'])
    expect(glyphs('សួស្តី', 'km')).toEqual(['សួស្តី'])
  })

  it('splits Latin per letter', () => {
    expect(glyphs('Hola', 'es')).toEqual(['H', 'o', 'l', 'a'])
  })

  it('swaps the whole word where Intl.Segmenter is missing, never splitting a grapheme', () => {
    vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }))
    try {
      expect(glyphs('สวัสดี', 'th')).toEqual(['สวัสดี'])
      expect(glyphs('Hola', 'es')).toEqual(['Hola'])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('the script details', () => {
  it('knows which words run right to left', () => {
    expect(isRightToLeft('ar')).toBe(true)
    expect(isRightToLeft('fa')).toBe(true)
    expect(isRightToLeft('he')).toBe(true)
    expect(isRightToLeft('ja')).toBe(false)
  })

  it('gives tall stacks their room', () => {
    for (const lang of ['th', 'hi', 'ta', 'my', 'km']) expect(TALL_SCRIPTS).toContain(lang)
  })
})

describe('revealTimeline', () => {
  it('dissolves the old glyphs left to right, 18 ms apart, then brings the new ones in from 120 ms', () => {
    const t = revealTimeline(['你', '好'], ['H', 'o', 'l', 'a'], false)
    expect(t.out.map((g) => g.delay)).toEqual([0, 18])
    expect(t.in.map((g) => g.delay)).toEqual([120, 138, 156, 174])
    expect(t.glyphMs).toBe(200)
    expect(t.widthMs).toBe(380)
    expect(t.total).toBe(174 + 200)
  })

  it('swaps at once under reduced motion: nothing leaves, nothing waits, no width animation', () => {
    const t = revealTimeline(['你', '好'], ['H', 'o', 'l', 'a'], true)
    expect(t.out).toEqual([])
    expect(t.in.every((g) => g.delay === 0)).toBe(true)
    expect(t.animate).toBe(false)
    expect(t.widthMs).toBe(0)
    expect(t.total).toBe(0)
  })
})
