import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateV1 } from '../src/utils/migrate';
import { dayKey } from '../src/features/stats/streak';
import {
  DATA_KEY,
  READ_ONLY_WARNING,
  SAVE_WARNING,
  TASKS_KEY,
  loadAll,
  saveAll,
} from '../src/utils/persistence';
import type { Task } from '../src/features/tasks/taskTypes';

/** Validates: Requirements 14.4, 14.5 (load order, quota error, read-back mismatch). */

const task: Task = {
  id: 't1',
  title: 'Feed the ghost',
  dueDate: null,
  createdAt: 1000,
  completedAt: null,
  monster: 'bat',
  isSample: false,
};

const v1 = JSON.stringify([task]);

describe('persistence.loadAll', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('step 1: uses valid hcj_data and leaves hcj_tasks alone', () => {
    const data = migrateV1([task]);
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
    localStorage.setItem(TASKS_KEY, '[]');
    const res = loadAll();
    expect(res.data).toEqual(data);
    expect(res.canSave).toBe(true);
    expect(res.warning).toBeNull();
    expect(localStorage.getItem(TASKS_KEY)).toBe('[]');
  });

  it('step 2: invalid hcj_data stays untouched, runs read-only with hcj_tasks', () => {
    localStorage.setItem(DATA_KEY, '{not json');
    localStorage.setItem(TASKS_KEY, v1);
    const res = loadAll();
    expect(res.canSave).toBe(false);
    expect(res.warning).toBe(READ_ONLY_WARNING);
    expect(res.data.candies.map((c) => c.id)).toEqual(['t1']);
    expect(saveAll(res.data)).toBe('disabled');
    expect(localStorage.getItem(DATA_KEY)).toBe('{not json');
    expect(localStorage.getItem(TASKS_KEY)).toBe(v1);
  });

  it('step 2: a newer version is not overwritten, and falls back to an empty jar', () => {
    const newer = JSON.stringify({ version: 3, candies: [] });
    localStorage.setItem(DATA_KEY, newer);
    const res = loadAll();
    expect(res.canSave).toBe(false);
    expect(res.warning).toBe(READ_ONLY_WARNING);
    expect(res.data.candies).toEqual([]);
    expect(saveAll(res.data)).toBe('disabled');
    expect(localStorage.getItem(DATA_KEY)).toBe(newer);
  });

  it('step 3: migrates hcj_tasks, writes hcj_data, keeps hcj_tasks', () => {
    localStorage.setItem(TASKS_KEY, v1);
    const res = loadAll();
    expect(res.canSave).toBe(true);
    expect(res.warning).toBeNull();
    expect(res.data).toEqual(migrateV1([task]));
    expect(JSON.parse(localStorage.getItem(DATA_KEY) ?? 'null')).toEqual(res.data);
    expect(localStorage.getItem(TASKS_KEY)).toBe(v1);
    expect(saveAll(res.data)).toBe('saved');
  });

  it('step 3: a quota error keeps the migrated data in memory and writes nothing', () => {
    localStorage.setItem(TASKS_KEY, v1);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const res = loadAll();
    expect(res.canSave).toBe(false);
    expect(res.warning).toBe(SAVE_WARNING);
    expect(res.data.candies.map((c) => c.id)).toEqual(['t1']);
    expect(saveAll(res.data)).toBe('disabled');
    expect(localStorage.getItem(DATA_KEY)).toBeNull();
    expect(localStorage.getItem(TASKS_KEY)).toBe(v1);
  });

  it('step 3: a read-back mismatch disables saving and warns', () => {
    localStorage.setItem(TASKS_KEY, v1);
    const realGet = Storage.prototype.getItem;
    const realSet = Storage.prototype.setItem;
    let written = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === DATA_KEY) written = true;
      realSet.call(this, k, v);
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
      return key === DATA_KEY && written ? '{"version":2,"corrupt":true}' : realGet.call(this, key);
    });
    const res = loadAll();
    expect(res.canSave).toBe(false);
    expect(res.warning).toBe(SAVE_WARNING);
    expect(res.data.candies.map((c) => c.id)).toEqual(['t1']);
    expect(saveAll(res.data)).toBe('disabled');
  });

  it('step 4: opened with an invite link, a new device gets the four empty default jars and no samples', () => {
    window.history.replaceState(null, '', `/#join=${'R'.repeat(22)}.${'T'.repeat(22)}`);
    try {
      const res = loadAll();
      expect(res.data).toEqual(migrateV1([]));
      expect(res.data.candies).toEqual([]);
      expect(res.data.jars).toHaveLength(4);
      expect(res.data.jars.some((j) => j.shared)).toBe(false);
      expect(res.canSave).toBe(true);
      expect(res.warning).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
    }
    // The same device without the link is a normal first visit again.
    expect(loadAll().data.candies.length).toBeGreaterThan(0);
  });

  it('step 4: existing data is never touched by an invite link', () => {
    localStorage.setItem(DATA_KEY, JSON.stringify({ ...migrateV1([]), candies: [] }));
    window.history.replaceState(null, '', `/#join=${'R'.repeat(22)}.${'T'.repeat(22)}`);
    try {
      expect(loadAll().data.candies).toEqual([]);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('step 4: neither key seeds the sample jar on the default jars, and saving works', () => {
    const res = loadAll();
    const empty = migrateV1([]);
    // The four default jars, then the sample shared jar "Family chores" (Req 8.2 of shared jars).
    expect({ ...res.data, candies: [], jars: res.data.jars.slice(0, 4), stats: empty.stats }).toEqual(empty);
    // A current sample streak: 6 days (best 14), last reach-out yesterday, so today is not Cleared yet.
    expect(res.data.stats).toMatchObject({ streak: 6, bestStreak: 14 });
    expect(res.data.stats.lastContactDay).not.toBe(dayKey(Date.now()));
    expect(res.data.candies.length).toBeGreaterThan(0);
    expect(res.data.candies.every((c) => c.isSample)).toBe(true);
    expect(res.data.jars).toHaveLength(5);
    expect(res.data.jars[4]).toMatchObject({ name: 'Family chores', shared: { sample: true } });
    expect(res.canSave).toBe(true);
    expect(res.warning).toBeNull();
    expect(saveAll(res.data)).toBe('saved');
    expect(localStorage.getItem(DATA_KEY)).not.toBeNull();
  });

  it('saveAll reports a quota failure after a good load', () => {
    const res = loadAll();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(saveAll(res.data)).toBe('failed');
  });
});
