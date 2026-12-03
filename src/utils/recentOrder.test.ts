import {
  clearRecentOrderForTests,
  compareByRecentFirst,
  markRecentlyCreated,
} from './recentOrder';

beforeEach(() => {
  clearRecentOrderForTests();
});

describe('recentOrder', () => {
  it('places newly created items at the top in reverse creation order', () => {
    const items = [
      { id: 'old-1', order: 1 },
      { id: 'old-2', order: 2 },
      { id: 'new-1', order: 3 },
      { id: 'new-2', order: 4 },
    ];

    markRecentlyCreated('sessions', 'new-1');
    markRecentlyCreated('sessions', 'new-2');

    const sorted = [...items].sort((a, b) =>
      compareByRecentFirst('sessions', a, b, (left, right) => left.order - right.order),
    );

    expect(sorted.map((item) => item.id)).toEqual(['new-2', 'new-1', 'old-1', 'old-2']);
  });

  it('falls back to the provided comparator when items have no recent timestamp', () => {
    const items = [
      { id: 'b', order: 2 },
      { id: 'a', order: 1 },
    ];

    const sorted = [...items].sort((a, b) =>
      compareByRecentFirst('schedules', a, b, (left, right) => left.order - right.order),
    );

    expect(sorted.map((item) => item.id)).toEqual(['a', 'b']);
  });
});
