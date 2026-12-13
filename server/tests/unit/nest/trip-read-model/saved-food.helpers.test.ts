import {
  hoursOf,
  isKind,
  nearestSaved,
  spokenWalk,
  whyOf,
  type SavedPlaceRow,
} from '../../../../src/nest/trip-read-model/saved-food.helpers';

import { describe, expect, it } from 'vitest';

function place(overrides: Partial<SavedPlaceRow> = {}): SavedPlaceRow & { trip: string } {
  return {
    name: 'Din Tai Fung Covent Garden',
    lat: 51.511249,
    lng: -0.1231764,
    address: '5 Henrietta St, London WC2E 8PS, UK',
    description: 'Taiwanese dumplings (xiao long bao). Optional dinner idea.',
    notes:
      'OPTIONAL — recommended by Anam (text, 25 Nov 2026). Dinner idea. Hours: Mon–Fri 12:00–23:00, Sun 11:00–22:00 (Google, checked 25 Nov; check holiday hours). Very popular: book ahead.',
    category_name: 'Restaurant',
    trip: 'Christmas in Europe',
    ...overrides,
  };
}

const COVENT_GARDEN = { lat: 51.5112, lng: -0.1232 };

describe('isKind', () => {
  it('takes restaurants and cafés for a meal, cafés only for coffee', () => {
    expect(isKind(place(), 'meal')).toBe(true);
    expect(isKind(place({ category_name: 'Bar/Cafe' }), 'meal')).toBe(true);
    expect(isKind(place(), 'coffee')).toBe(false);
    expect(isKind(place({ category_name: 'Attraction' }), 'meal')).toBe(false);
  });

  it('takes a food place as a bakery only when its name or notes say so', () => {
    expect(isKind(place(), 'bakery')).toBe(false);
    expect(isKind(place({ name: "GAIL's Bakery Marylebone", category_name: 'Bar/Cafe' }), 'bakery')).toBe(true);
    expect(isKind(place({ name: 'Beigel Bake', notes: '24-hour East End Jewish bakery' }), 'bakery')).toBe(true);
    // A tour at Baker Street is not a bakery.
    expect(isKind(place({ name: 'Hidden London: Baker Street tour', category_name: 'Activity' }), 'bakery')).toBe(
      false,
    );
  });
});

describe('whyOf and hoursOf', () => {
  it('gives the reason without the hours, and the hours on their own', () => {
    const why = whyOf(place());
    expect(why).toContain('recommended by Anam');
    expect(why).not.toContain('12:00');
    expect(hoursOf(place())).toContain('Mon–Fri 12:00–23:00');
  });

  it('skips the bookkeeping lines of structured notes', () => {
    const why = whyOf(
      place({
        description: null,
        notes:
          'Leg: London – Spitalfields\nKind: food\nAddress: 159 Brick Lane\nWebsite: https://x.example\nDates/hours (trip notes): 24h\nNotes: Salt beef beigel; ask for pickles.',
      }),
    );
    expect(why).toBe('Salt beef beigel; ask for pickles.');
  });

  it('drops sentences about money', () => {
    expect(whyOf(place({ description: 'Set menu £45 a head.', notes: 'Saved by Don.' }))).toBe('Saved by Don.');
  });
});

describe('spokenWalk', () => {
  it('says feet when close and minutes further off', () => {
    expect(spokenWalk(60)).toBe('about two hundred feet away');
    expect(spokenWalk(800)).toBe("roughly 13 minutes' walk");
  });
});

describe('nearestSaved', () => {
  it('answers the nearest within the radius, at most five, each place once', () => {
    const rows = [
      place(),
      place({ trip: 'Atlanta' }),
      place({ name: 'Far Away Grill', lat: 51.53, lng: -0.1232 }),
      ...Array.from({ length: 6 }, (_, i) =>
        place({ name: `Cafe ${i}`, category_name: 'Bar/Cafe', lat: 51.5112 + i * 0.0005 }),
      ),
      place({ name: 'No pin', lat: null, lng: null }),
    ];
    const found = nearestSaved(rows, COVENT_GARDEN, 'meal', 1200);
    expect(found).toHaveLength(5);
    expect(found[0].name).toBe('Cafe 0');
    expect(found.filter((f) => f.name === 'Din Tai Fung Covent Garden')).toHaveLength(1);
    expect(found.some((f) => f.name === 'Far Away Grill')).toBe(false);
    expect(found.some((f) => f.name === 'No pin')).toBe(false);
  });

  it('answers nothing when nothing saved is that close', () => {
    expect(nearestSaved([place()], { lat: 33.75, lng: -84.37 }, 'meal', 1200)).toEqual([]);
  });
});
