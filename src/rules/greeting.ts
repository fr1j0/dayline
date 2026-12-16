/** "Hello" in one language: the word in its own script, as a dictionary would give it. */
export interface Hello {
  /** The everyday hello, in its native script. */
  word: string
  /** BCP-47 tag, for the `lang` attribute and the system font it picks. */
  lang: string
  /** The language's English name. */
  language: string
  /** The standard romanization (Hepburn, Hanyu Pinyin, Jyutping, Revised Romanization, IAST/ISO 15919, …); none for Latin script. */
  romanized?: string
  /** A plain English respelling, the stressed syllable in capitals. */
  respelling: string
  /** Latin or Cyrillic: Caveat has its glyphs, so it is set in that script font. Other scripts stay upright. */
  script?: true
}

// Thirty languages, Asian ones well represented, each word the common everyday hello.
export const HELLOS: readonly Hello[] = [
  { word: 'Hello', lang: 'en', language: 'English', respelling: 'heh-LOH', script: true },
  { word: 'Hola', lang: 'es', language: 'Spanish', respelling: 'OH-lah', script: true },
  { word: 'Bonjour', lang: 'fr', language: 'French', respelling: 'bohn-ZHOOR', script: true },
  { word: 'Hallo', lang: 'de', language: 'German', respelling: 'HAH-loh', script: true },
  { word: 'Ciao', lang: 'it', language: 'Italian', respelling: 'CHOW', script: true },
  { word: 'Olá', lang: 'pt', language: 'Portuguese', respelling: 'oh-LAH', script: true },
  { word: 'Привет', lang: 'ru', language: 'Russian', romanized: 'privet', respelling: 'pree-VYET', script: true },
  { word: 'Γεια σου', lang: 'el', language: 'Greek', romanized: 'geia sou', respelling: 'YAH-soo' },
  { word: 'Merhaba', lang: 'tr', language: 'Turkish', respelling: 'MEHR-hah-bah', script: true },
  { word: 'مرحبًا', lang: 'ar', language: 'Arabic', romanized: 'marḥaban', respelling: 'MAR-ha-ban' },
  { word: 'שלום', lang: 'he', language: 'Hebrew', romanized: 'shalom', respelling: 'shah-LOHM' },
  { word: 'سلام', lang: 'fa', language: 'Persian', romanized: 'salâm', respelling: 'sah-LAHM' },
  { word: 'Habari', lang: 'sw', language: 'Swahili', respelling: 'hah-BAH-ree', script: true },
  { word: 'Sawubona', lang: 'zu', language: 'Zulu', respelling: 'sah-woo-BOH-nah', script: true },
  { word: 'こんにちは', lang: 'ja', language: 'Japanese', romanized: 'konnichiwa', respelling: 'kohn-NEE-chee-wah' },
  { word: '안녕하세요', lang: 'ko', language: 'Korean', romanized: 'annyeonghaseyo', respelling: 'ahn-nyung-HAH-say-yoh' },
  { word: '你好', lang: 'zh-Hans', language: 'Mandarin Chinese', romanized: 'nǐ hǎo', respelling: 'nee HOW' },
  { word: '你好', lang: 'yue-Hant-HK', language: 'Cantonese', romanized: 'nei5 hou2', respelling: 'nay HOH' },
  { word: 'สวัสดี', lang: 'th', language: 'Thai', romanized: 'sà-wàt-dii', respelling: 'sa-wat-DEE' },
  { word: 'Xin chào', lang: 'vi', language: 'Vietnamese', respelling: 'sin CHOW', script: true },
  { word: 'नमस्ते', lang: 'hi', language: 'Hindi', romanized: 'namaste', respelling: 'nuh-MUS-tay' },
  { word: 'নমস্কার', lang: 'bn', language: 'Bengali', romanized: 'nômoskar', respelling: 'NOH-mosh-kar' },
  { word: 'வணக்கம்', lang: 'ta', language: 'Tamil', romanized: 'vaṇakkam', respelling: 'vah-NAHK-kum' },
  { word: 'नमस्ते', lang: 'ne', language: 'Nepali', romanized: 'namaste', respelling: 'nuh-MUS-tay' },
  { word: 'Halo', lang: 'id', language: 'Indonesian', respelling: 'HAH-loh', script: true },
  { word: 'Helo', lang: 'ms', language: 'Malay', respelling: 'HEH-loh', script: true },
  { word: 'Kumusta', lang: 'fil', language: 'Filipino', respelling: 'koo-moos-TAH', script: true },
  { word: 'សួស្តី', lang: 'km', language: 'Khmer', romanized: 'suŏsdei', respelling: 'soo-uhs-DEY' },
  { word: 'ສະບາຍດີ', lang: 'lo', language: 'Lao', romanized: 'sabaidi', respelling: 'sa-bai-DEE' },
  { word: 'မင်္ဂလာပါ', lang: 'my', language: 'Burmese', romanized: 'mingalaba', respelling: 'min-gah-lah-BAH' },
]

const ENGLISH = HELLOS[0]
const primary = (tag: string | undefined) => (tag ?? '').toLowerCase().split('-')[0]

export const helloFor = (lang: string): Hello | undefined => HELLOS.find((h) => h.lang === lang)

/** Chinese as written in Hong Kong and Macau: the hello there is Cantonese. */
const CANTONESE_REGIONS = /^zh(-hant)?-(hk|mo)$/

/**
 * The user's own hello, from the system language: Cantonese for Hong Kong and Macau Chinese, else an exact
 * tag first, then the primary subtag; English when unknown.
 */
export function localHello(userLanguage: string | undefined): Hello {
  const tag = (userLanguage ?? '').toLowerCase()
  if (!tag) return ENGLISH
  const wanted = CANTONESE_REGIONS.test(tag) ? 'yue' : tag
  return HELLOS.find((h) => h.lang.toLowerCase() === wanted)
    ?? HELLOS.find((h) => primary(h.lang) === primary(wanted)) ?? ENGLISH
}

/**
 * A random hello, never the previous one (by `lang`) nor the same word in another language (你好 is both
 * Mandarin and Cantonese). For an English speaker English is left out: hovering would have nothing to
 * translate.
 */
export function pickHello(previous?: string, rand: () => number = Math.random, userLanguage?: string): Hello {
  const last = previous ? helloFor(previous) : undefined
  const english = primary(userLanguage) === 'en'
  const pool = HELLOS.filter((h) => h.lang !== previous && h.word !== last?.word && !(english && h.lang === 'en'))
  return pool[Math.min(Math.floor(rand() * pool.length), pool.length - 1)]
}

/** The first word of the GitHub profile name, or the login when there is no name. */
export function firstName(name: string | null | undefined, login: string): string {
  return name?.trim().split(/\s+/)[0] || login
}

const RTL = ['ar', 'fa', 'he']
export const isRightToLeft = (lang: string) => RTL.includes(primary(lang))

/** Scripts whose marks stack above and below: the word gets a taller line so nothing is clipped. */
export const TALL_SCRIPTS: readonly string[] = ['th', 'hi', 'ne', 'bn', 'ta', 'my', 'km', 'lo']
export const isTall = (lang: string) => TALL_SCRIPTS.includes(primary(lang))

/**
 * Joined (Arabic, Persian), right-to-left, and Khmer and Burmese, whose stacked consonants span
 * grapheme boundaries: split into boxes they would lose their joins, order or stacks, so they move as
 * one piece.
 */
const WHOLE = ['ar', 'fa', 'he', 'km', 'my']

/**
 * The word's glyphs for the dissolve: grapheme clusters by Intl.Segmenter, never code units. Without
 * Intl.Segmenter (older WebKit) the word swaps whole rather than risk splitting a grapheme.
 */
export function glyphs(word: string, lang: string): string[] {
  if (WHOLE.includes(primary(lang)) || typeof Intl.Segmenter !== 'function') return [word]
  const segmenter = new Intl.Segmenter(lang, { granularity: 'grapheme' })
  return [...segmenter.segment(word)].map((s) => s.segment)
}

export const GLYPH_STAGGER_MS = 18
export const GLYPH_MS = 200
export const ARRIVE_AT_MS = 120
export const WIDTH_MS = 380

export interface RevealTimeline {
  out: { glyph: string; delay: number }[]
  in: { glyph: string; delay: number }[]
  /** False under reduced motion: an instant swap. */
  animate: boolean
  glyphMs: number
  widthMs: number
  /** When the last glyph has arrived. */
  total: number
}

/** The glyph dissolve from one word to another; under reduced motion, an instant swap. */
export function revealTimeline(from: string[], to: string[], reducedMotion: boolean): RevealTimeline {
  if (reducedMotion) {
    return { out: [], in: to.map((glyph) => ({ glyph, delay: 0 })), animate: false, glyphMs: 0, widthMs: 0, total: 0 }
  }
  const out = from.map((glyph, i) => ({ glyph, delay: i * GLYPH_STAGGER_MS }))
  const arrive = to.map((glyph, i) => ({ glyph, delay: ARRIVE_AT_MS + i * GLYPH_STAGGER_MS }))
  const last = arrive.length > 0 ? arrive[arrive.length - 1].delay : 0
  return { out, in: arrive, animate: true, glyphMs: GLYPH_MS, widthMs: WIDTH_MS, total: last + GLYPH_MS }
}
