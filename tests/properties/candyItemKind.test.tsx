import { fireEvent, render, screen } from '@testing-library/react';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandyItem } from '../../src/features/candy/CandyItem';
import { stageOf } from '../../src/features/candy/stageOf';
import { personDecay } from '../../src/features/people/personDecay';
import type { PersonCandy } from '../../src/features/people/personTypes';
import { decayFunction } from '../../src/features/tasks/decayFunction';
import { TaskStoreProvider } from '../../src/features/tasks/taskStore';
import type { Task } from '../../src/features/tasks/taskTypes';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

const person: PersonCandy = {
  kind: 'person',
  id: 'p1',
  monster: 'bat',
  createdAt: NOW - 40 * DAY,
  jarId: 'jar-1',
  isSample: false,
  name: 'Grandma Ghoul',
  phone: '',
  email: '',
  tags: [],
  notes: '',
  rhythm: { n: 10, unit: 'day' },
  importantDates: [],
  lastContactAt: NOW - 9 * DAY, // 0.9 of the period: Spooky
  snoozedUntil: null,
  history: [],
};

const task: Task = {
  id: 't1',
  title: 'Write report',
  dueDate: NOW - 3_600_000,
  monster: 'pumpkin',
  isSample: false,
  createdAt: NOW - 10_000_000,
  completedAt: null,
};

describe('stageOf adapter', () => {
  // Validates: Requirements 1.3, 3.8
  it('treats a value without kind as a Task', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        fc.option(fc.integer({ min: 0, max: 4_000_000_000_000 }), { nil: null }),
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (createdAt, dueDate, now) => {
          const t: Task = { ...task, createdAt, dueDate };
          expect(stageOf(t, now)).toBe(decayFunction(t, now));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Validates: Requirement 3.7
  it('uses personDecay for a Person', () => {
    expect(stageOf(person, NOW)).toBe(personDecay(person, NOW));
    expect(stageOf(person, NOW)).toBe('Spooky');
  });
});

describe('CandyItem kind awareness', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function renderCandy(c: Task | PersonCandy) {
    return render(
      <TaskStoreProvider>
        <svg>
          <CandyItem task={c} x={100} y={100} rotation={0} />
        </svg>
      </TaskStoreProvider>,
    );
  }

  // Validates: Requirements 3.7, 13.3
  it('labels a Person with name, kind and person stage, and shows the name on the note', () => {
    renderCandy(person);
    const el = screen.getByRole('button', { name: 'Grandma Ghoul, Person, Spooky' });
    expect(el.getAttribute('data-decay-stage')).toBe('Spooky');
    fireEvent.focus(el); // focus shows the note
    expect(el.querySelector('[data-testid="candy-note"]')?.textContent).toContain('Grandma Ghoul');
  });

  // Validates: Requirements 3.8, 1.3
  it('keeps the Task label as title and stage', () => {
    renderCandy(task);
    const el = screen.getByRole('button', { name: 'Write report, Haunted' });
    expect(el.getAttribute('data-decay-stage')).toBe('Haunted');
  });
});
