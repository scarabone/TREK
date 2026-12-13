import { canRead, canReadTrips } from '../../mcp/scopes';
import { McpController, ok, Tool, TOOL_ANNOTATIONS_READONLY, type McpContext } from '../../nest-mcp';
import { PlacesService } from '../places/places.service';
import { nearestSaved, type FoodKind, type SavedPlaceRow } from './saved-food.helpers';
import { TripReadModelService } from './trip-read-model.service';
import { Injectable } from '@nestjs/common';

import { z } from 'zod';

const DEFAULT_RADIUS_M = 1200;

/** The food places the travellers saved on their trips, near where they stand. */
@Injectable()
export class SavedFoodService {
  constructor(
    private readonly readModel: TripReadModelService,
    private readonly places: PlacesService,
  ) {}

  async near(userId: number, at: { lat: number; lng: number }, kind: FoodKind, radiusM: number) {
    const trips = (await this.readModel.tripsOf(userId)).filter((t) => !t.is_archived);
    const lists = await Promise.all(
      trips.map(async (trip) =>
        ((await this.places.list(String(trip.id), {})) as unknown as SavedPlaceRow[]).map((p) => ({
          ...p,
          trip: trip.title,
        })),
      ),
    );
    const rows: (SavedPlaceRow & { trip: string })[] = lists.flat();
    return nearestSaved(rows, at, kind, radiusM);
  }
}

/**
 * The read a voice guide makes before suggesting somewhere to eat: the
 * restaurants, cafés and bakeries the travellers saved on their trips, nearest
 * first, with why each was saved. Small enough to read aloud, unlike
 * list_places, which answers every place of a trip with every field.
 */
@McpController()
export class SavedFoodMcp {
  constructor(private readonly saved: SavedFoodService) {}

  @Tool({
    name: 'find_saved_food_near',
    description:
      'The restaurants, cafés and bakeries the travellers saved as places on their trips, nearest first, at most five, within radius_m of a position: each with its name, its category, how far it is (said as a guide would, a rough walking time from the straight-line distance), its address, why it was saved (from its description and notes, without prices or references) and any opening hours its notes give (hours_in_notes, which may be out of date). kind "meal" covers restaurants and cafés, "coffee" cafés only, "bakery" the food places whose name or notes say bakery, pastries or the like. Every trip that is not archived is searched; an empty list means nothing saved is that close.',
    inputSchema: {
      lat: z.number().min(-90).max(90).describe('Latitude of the travellers, e.g. 51.5112'),
      lng: z.number().min(-180).max(180).describe('Longitude of the travellers, e.g. -0.1232'),
      kind: z
        .enum(['meal', 'bakery', 'coffee'])
        .optional()
        .default('meal')
        .describe('"meal" (restaurant or café, the default), "bakery", or "coffee"'),
      radius_m: z
        .number()
        .int()
        .min(100)
        .max(3000)
        .optional()
        .default(DEFAULT_RADIUS_M)
        .describe('How far to look, in metres; 1200 (about a 20-minute walk) when left out'),
    },
    annotations: TOOL_ANNOTATIONS_READONLY,
    access: (ctx: { scopes: string[] | null }) => canReadTrips(ctx.scopes) && canRead(ctx.scopes, 'places'),
  })
  async findSavedFoodNear(
    { lat, lng, kind, radius_m }: { lat: number; lng: number; kind?: FoodKind; radius_m?: number },
    ctx: McpContext,
  ) {
    const places = await this.saved.near(ctx.userId, { lat, lng }, kind ?? 'meal', radius_m ?? DEFAULT_RADIUS_M);
    return ok({ places });
  }
}
