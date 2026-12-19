import { describe, expect, it } from 'vitest'
import { looksLikeQualifier, parseQualifier, splitQuery } from './query'

describe('splitQuery: pasted text into chip texts', () => {
  it('splits on spaces outside quotes', () => {
    expect(splitQuery('label:bug -status:"In review"  iteration:@current fix login'))
      .toEqual(['label:bug', '-status:"In review"', 'iteration:@current', 'fix', 'login'])
  })

  it('keeps commas and spaces inside quotes in one chip', () => {
    expect(splitQuery('label:"needs, triage",ui')).toEqual(['label:"needs, triage",ui'])
  })

  it('gives nothing for blank text', () => {
    expect(splitQuery('   ')).toEqual([])
  })
})

describe('parseQualifier', () => {
  it('reads a negated field with a quoted value', () => {
    expect(parseQualifier('-status:"In review"')).toEqual({
      text: '-status:"In review"', kind: 'field', field: 'status', negated: true, op: '=', values: ['In review'], error: null,
    })
  })

  it('reads commas as several values, quotes keeping theirs', () => {
    expect(parseQualifier('label:bug,ui').values).toEqual(['bug', 'ui'])
    expect(parseQualifier('label:"needs, triage",ui').values).toEqual(['needs, triage', 'ui'])
  })

  it('reads comparisons and ranges', () => {
    expect(parseQualifier('estimate:>=3')).toMatchObject({ op: '>=', values: ['3'] })
    expect(parseQualifier('estimate:<2')).toMatchObject({ op: '<', values: ['2'] })
    expect(parseQualifier('target:2026-12-01..*')).toMatchObject({ op: 'range', values: ['2026-12-01', '*'] })
  })

  it('reads no: and has:', () => {
    expect(parseQualifier('no:assignee')).toMatchObject({ kind: 'no', field: 'assignee', negated: false })
    expect(parseQualifier('has:label')).toMatchObject({ kind: 'has', field: 'label' })
  })

  it('lowercases the field, not the value', () => {
    expect(parseQualifier('Label:Bug')).toMatchObject({ field: 'label', values: ['Bug'] })
  })

  it('says when a value is missing', () => {
    expect(parseQualifier('label:').error).toBe('A value is missing after “label:”')
  })

  it('reads plain words and quoted phrases as a title search', () => {
    expect(parseQualifier('"date picker"')).toMatchObject({ kind: 'title', field: '', values: ['date picker'], error: null })
    expect(parseQualifier('-cache')).toMatchObject({ kind: 'title', negated: true, values: ['cache'] })
  })

  it('says so when a value has a space and no quotes: two qualifiers typed as one', () => {
    expect(parseQualifier('label:bug -status:Done').error).toBe('Put quotes around a value with spaces, or add each filter as its own chip')
    expect(parseQualifier('status:"In review"').error).toBeNull()
  })

  it('trims the text it keeps', () => {
    expect(parseQualifier('  label:bug ').text).toBe('label:bug')
  })
})

describe('looksLikeQualifier', () => {
  it('is a field and a colon, outside quotes', () => {
    expect(looksLikeQualifier('label:b')).toBe(true)
    expect(looksLikeQualifier('-status:')).toBe(true)
    expect(looksLikeQualifier('fix login')).toBe(false)
    expect(looksLikeQualifier('"a:b"')).toBe(false)
    // "Size: Medium" is the bar's own card size, typed with a space: not a qualifier.
    expect(looksLikeQualifier('size: m')).toBe(false)
    expect(looksLikeQualifier('size:')).toBe(true)
  })
})
