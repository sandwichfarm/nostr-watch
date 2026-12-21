/** Syntax colours from the approved design (mockup.css, --syn-*), as Shiki themes. */
const theme = (name: string, type: 'dark' | 'light', c: { fg: string; bg: string; key: string; str: string; num: string; com: string; fn: string }) => ({
  name,
  type,
  colors: { 'editor.background': c.bg, 'editor.foreground': c.fg },
  tokenColors: [
    { settings: { foreground: c.fg } },
    { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: c.com, fontStyle: 'italic' } },
    { scope: ['keyword', 'storage', 'storage.type', 'storage.modifier', 'keyword.control', 'keyword.operator.new', 'variable.language', 'constant.language'], settings: { foreground: c.key } },
    { scope: ['string', 'string.quoted', 'string.template', 'string.regexp', 'support.type.property-name.json', 'punctuation.definition.string', 'markup.inline.raw'], settings: { foreground: c.str } },
    { scope: ['constant.numeric', 'constant.other', 'support.constant'], settings: { foreground: c.num } },
    { scope: ['entity.name.function', 'support.function', 'meta.function-call entity.name.function', 'entity.name.type', 'entity.name.class', 'support.class', 'entity.other.inherited-class'], settings: { foreground: c.fn } },
    { scope: ['entity.name.tag', 'entity.other.attribute-name', 'keyword.other.unit'], settings: { foreground: c.key } },
  ],
})

export const shikiDark = theme('nw-dark', 'dark', { fg: '#e6e7e9', bg: '#101114', key: '#c3a3ff', str: '#9fdcb5', num: '#ffc66d', com: '#7d828a', fn: '#6cd0ec' })
export const shikiLight = theme('nw-light', 'light', { fg: '#16181b', bg: '#f0f1f4', key: '#5f37b3', str: '#0b6f3c', num: '#8f5400', com: '#676c74', fn: '#006890' })
