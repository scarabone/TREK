/**
 * find_saved_food_near over MCP, against the booted container: the saved
 * restaurants, cafés and bakeries of a traveller's trips nearest a position,
 * each with why it was saved, and nothing from a trip they cannot see.
 */
import { buildApp } from '../../src/bootstrap';
import { createLocalMcpServer, McpRegistryService } from '../../src/nest-mcp';
import { withRequestContext } from '../../src/nest/database/request-context';
import { makeCategory, makePlace } from '../helpers/factories/places';
import { makeTrip } from '../helpers/factories/trips';
import { makeUser } from '../helpers/factories/users';
import { MikroORM } from '@mikro-orm/core';
import { Client } from '@modelcontextprotocol/sdk/client/index';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory';
import type { INestApplication } from '@nestjs/common';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let app: INestApplication;
let orm: MikroORM;

beforeAll(async () => {
  app = await buildApp();
  orm = app.get(MikroORM);
}, 60_000);

afterAll(async () => {
  await app?.close();
});

async function callTool(userId: number, args: Record<string, unknown>, scopes: string[] | null = null) {
  const name = 'find_saved_food_near';
  const server = createLocalMcpServer('TREK saved food e2e');
  const around = (_info: unknown, call: () => unknown): unknown => withRequestContext(orm, call);
  await withRequestContext(orm, () =>
    app
      .get(McpRegistryService)
      .attach(
        server,
        { userId, scopes, isStaticToken: false },
        { include: (kind, tool) => kind === 'tool' && tool === name, around },
      ),
  );
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'saved-food-e2e', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const tools = await client.listTools().then(
      (r) => r.tools,
      () => [],
    );
    if (!tools.some((t) => t.name === name)) return { unlisted: true };
    const result = await client.callTool({ name, arguments: args });
    const content = Array.isArray(result.content) ? (result.content as Array<{ text?: string }>) : [];
    const text = content[0]?.text ?? '';
    return result.isError === true ? { error: text } : JSON.parse(text);
  } finally {
    await client.close();
    await server.close();
  }
}

const COVENT_GARDEN = { lat: 51.5112, lng: -0.1232 };

async function londonTrip() {
  const { user } = await makeUser(orm);
  const trip = await makeTrip(orm, user.id, { title: 'London Christmas' });
  const restaurant = await makeCategory(orm, { name: 'Restaurant' });
  const cafe = await makeCategory(orm, { name: 'Bar/Cafe' });
  const sight = await makeCategory(orm, { name: 'Attraction' });
  await makePlace(orm, trip.id, {
    name: 'Din Tai Fung Covent Garden',
    lat: 51.511249,
    lng: -0.1231764,
    category: restaurant.id,
    description: 'Taiwanese dumplings.',
    notes: 'Recommended by Anam. Set menu £45 a head. Hours: Mon–Fri 12:00–23:00.',
  });
  await makePlace(orm, trip.id, {
    name: "GAIL's Bakery",
    lat: 51.5118,
    lng: -0.1229,
    category: cafe.id,
    notes: 'Cinnamon buns for the morning walk.',
  });
  await makePlace(orm, trip.id, { name: 'Royal Opera House', lat: 51.5129, lng: -0.1222, category: sight.id });
  await makePlace(orm, trip.id, { name: 'Dishoom Shoreditch', lat: 51.5245, lng: -0.0768, category: restaurant.id });
  return { user, trip };
}

describe('find_saved_food_near', () => {
  it('answers the saved food places nearest first, with why, and no prices', async () => {
    const { user } = await londonTrip();
    const { places } = await callTool(user.id, { ...COVENT_GARDEN });
    expect(places.map((p: { name: string }) => p.name)).toEqual(['Din Tai Fung Covent Garden', "GAIL's Bakery"]);
    expect(places[0].why).toContain('Recommended by Anam');
    expect(JSON.stringify(places)).not.toContain('£');
    expect(places[0].hours_in_notes).toContain('Mon–Fri');
    expect(places[0].distance).toMatch(/feet away$/);
  });

  it('answers only bakeries for kind bakery and only cafés for coffee', async () => {
    const { user } = await londonTrip();
    expect(
      (await callTool(user.id, { ...COVENT_GARDEN, kind: 'bakery' })).places.map((p: { name: string }) => p.name),
    ).toEqual(["GAIL's Bakery"]);
    expect((await callTool(user.id, { ...COVENT_GARDEN, kind: 'coffee' })).places).toHaveLength(1);
  });

  it("never answers another traveller's places", async () => {
    await londonTrip();
    const { user: stranger } = await makeUser(orm);
    expect((await callTool(stranger.id, { ...COVENT_GARDEN })).places).toEqual([]);
  });

  it('is not offered without the places read scope', async () => {
    const { user } = await londonTrip();
    expect(await callTool(user.id, { ...COVENT_GARDEN }, ['trips:read'])).toEqual({ unlisted: true });
  });
});
