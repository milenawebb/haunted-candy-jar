import { describe, expect, it } from 'vitest'
import { DEFAULT_JARS } from '../../src/features/jars/jarTypes'
import { draftToInput, newPersonDraft, personToDraft } from '../../src/features/people/personDraft'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { validatePersonInput } from '../../src/features/people/personTypes'

/** Validates: Requirements 2.10, 2.11 (an edit keeps what the form cannot show). */
describe('person draft', () => {
  it('keeps the year of an important date through an edit round trip', () => {
    const person: PersonCandy = {
      kind: 'person',
      id: 'p',
      monster: 'bat',
      createdAt: 0,
      jarId: 'jar-clients',
      isSample: false,
      name: 'Wanda Witch',
      phone: '',
      email: '',
      tags: [],
      notes: '',
      rhythm: { n: 2, unit: 'week' },
      importantDates: [
        { id: 'd1', kind: 'birthday', month: 10, day: 31, year: 1990 },
        { id: 'd2', kind: 'home', month: 5, day: 4 },
      ],
      lastContactAt: null,
      snoozedUntil: null,
      history: [],
    }
    const input = draftToInput(personToDraft(person))
    expect(input.importantDates[0]).toMatchObject({ id: 'd1', year: 1990 })
    expect('year' in input.importantDates[1]!).toBe(false)
    const v = validatePersonInput(input)
    expect(v.ok && v.value.importantDates[0]?.year).toBe(1990)
  })

  it('a new draft has no year', () => {
    expect(newPersonDraft(DEFAULT_JARS).dates).toEqual([])
  })
})
