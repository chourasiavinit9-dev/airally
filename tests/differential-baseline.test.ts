/**
 * Permanent differential regression suite locking behaviour to baseline commit `e18f73e`.
 * Covers:
 *   1. Full PM2.5 sweep (0..600 in steps of 0.5 — 1,201 points) across CPCB India AQI,
 *      CPCB category label, India level, US EPA AQI value & level, and UI severity code.
 *   2. Exact HTTP status & JSON bodies for GET /api/guidance, /api/hacks, /api/community,
 *      /api/demo-family, and invalid/error endpoints (bad coordinates, invalid /api/plan,
 *      invalid /api/room-audit, and unknown /api paths).
 */
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import {
  aqiToLevel,
  indiaAqiCategoryLabel,
  indiaAqiToLevel,
  pm25ToIndiaAqi,
  pm25ToUsAqi,
} from '../src/lib/impactEngine.ts';
import { pm25SeverityCode } from '../src/utils/aqiUi.ts';

function baselinePm25ToUsAqi(pm25: number): number {
  const c = Math.max(0, Math.floor(pm25 * 10) / 10);
  const breakpoints: Array<[number, number, number, number]> = [
    [0.0, 9.0, 0, 50],
    [9.1, 35.4, 51, 100],
    [35.5, 55.4, 101, 150],
    [55.5, 125.4, 151, 200],
    [125.5, 225.4, 201, 300],
    [225.5, 325.4, 301, 400],
    [325.5, 500.4, 401, 500],
  ];
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (c <= cHigh) {
      return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
    }
  }
  return Math.min(999, Math.round(500 + (c - 500.4) * 0.5));
}

function baselinePm25ToIndiaAqi(pm25: number): number {
  const c = Math.max(0, Math.round(pm25 * 10) / 10);
  const breakpoints: Array<[number, number, number, number]> = [
    [0, 30, 0, 50],
    [30, 60, 51, 100],
    [60, 90, 101, 200],
    [90, 120, 201, 300],
    [120, 250, 301, 400],
    [250, 380, 401, 500],
  ];
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (c <= cHigh) {
      return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
    }
  }
  return Math.min(999, Math.round(500 + (c - 380) * (99 / 130)));
}

function baselineIndiaCategory(indiaAqi: number): string {
  if (indiaAqi <= 50) return 'Good';
  if (indiaAqi <= 100) return 'Satisfactory';
  if (indiaAqi <= 200) return 'Moderate';
  if (indiaAqi <= 300) return 'Poor';
  if (indiaAqi <= 400) return 'Very Poor';
  return 'Severe';
}

function baselineIndiaLevel(indiaAqi: number) {
  if (indiaAqi <= 50) return 'good';
  if (indiaAqi <= 100) return 'moderate';
  if (indiaAqi <= 200) return 'sensitive';
  if (indiaAqi <= 300) return 'unhealthy';
  if (indiaAqi <= 400) return 'very_unhealthy';
  return 'hazardous';
}

function baselineUsLevel(aqi: number) {
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 150) return 'sensitive';
  if (aqi <= 200) return 'unhealthy';
  if (aqi <= 300) return 'very_unhealthy';
  return 'hazardous';
}

function baselineSeverityCode(pm25: number): string {
  if (pm25 <= 15) return 'LOW';
  if (pm25 <= 55) return 'MOD';
  if (pm25 <= 150) return 'HIGH';
  return 'SEV';
}

function readJsonData(fileName: string): unknown {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'data', fileName), 'utf8'));
}

describe('Differential regression parity vs baseline e18f73e', () => {
  it('matches e18f73e across PM2.5 sweep 0..600 step 0.5 (1,201 points)', () => {
    const discrepancies: Array<{ pm25: number; field: string; got: unknown; expected: unknown }> =
      [];

    for (let i = 0; i <= 1200; i++) {
      const pm25 = i * 0.5;
      const gotIndia = pm25ToIndiaAqi(pm25);
      const expIndia = baselinePm25ToIndiaAqi(pm25);
      if (gotIndia !== expIndia) {
        discrepancies.push({ pm25, field: 'indiaAqi', got: gotIndia, expected: expIndia });
      }

      const gotCat = indiaAqiCategoryLabel(gotIndia);
      const expCat = baselineIndiaCategory(expIndia);
      if (gotCat !== expCat) {
        discrepancies.push({ pm25, field: 'indiaCategory', got: gotCat, expected: expCat });
      }

      const gotIndiaLvl = indiaAqiToLevel(gotIndia);
      const expIndiaLvl = baselineIndiaLevel(expIndia);
      if (gotIndiaLvl !== expIndiaLvl) {
        discrepancies.push({ pm25, field: 'indiaLevel', got: gotIndiaLvl, expected: expIndiaLvl });
      }

      const gotUs = pm25ToUsAqi(pm25);
      const expUs = baselinePm25ToUsAqi(pm25);
      if (gotUs !== expUs) {
        discrepancies.push({ pm25, field: 'usAqi', got: gotUs, expected: expUs });
      }

      const gotUsLvl = aqiToLevel(gotUs);
      const expUsLvl = baselineUsLevel(expUs);
      if (gotUsLvl !== expUsLvl) {
        discrepancies.push({ pm25, field: 'usLevel', got: gotUsLvl, expected: expUsLvl });
      }

      const gotSev = pm25SeverityCode(pm25);
      const expSev = baselineSeverityCode(pm25);
      if (gotSev !== expSev) {
        discrepancies.push({ pm25, field: 'severityCode', got: gotSev, expected: expSev });
      }
    }

    expect(discrepancies).toEqual([]);
  });

  describe('API payload & error shape parity', () => {
    let server: Server;
    let baseUrl = '';

    beforeAll(async () => {
      const app = await createApp({ serveClient: false });
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
      });
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(
      () =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    );

    it('matches GET /api/guidance, /api/hacks, /api/community, /api/demo-family verbatim', async () => {
      const guidanceRes = await fetch(`${baseUrl}/api/guidance`);
      expect(guidanceRes.status).toBe(200);
      expect(await guidanceRes.json()).toEqual(readJsonData('guidance.json'));

      const hacksRes = await fetch(`${baseUrl}/api/hacks`);
      expect(hacksRes.status).toBe(200);
      expect(await hacksRes.json()).toEqual({ hacks: readJsonData('hacks.json') });

      const communityRes = await fetch(`${baseUrl}/api/community`);
      expect(communityRes.status).toBe(200);
      expect(await communityRes.json()).toEqual(readJsonData('demo/community.json'));

      const seed = readJsonData('demo/asansol-smog.json') as {
        demoFamily: unknown;
        scenarioNote: unknown;
      };
      const familyRes = await fetch(`${baseUrl}/api/demo-family`);
      expect(familyRes.status).toBe(200);
      expect(await familyRes.json()).toEqual({
        profile: seed.demoFamily,
        scenarioNote: seed.scenarioNote,
      });
    });

    it('matches e18f73e status & JSON error responses for bad coordinates, invalid payloads, and unknown routes', async () => {
      for (const coordUrl of [
        '/api/air-quality',
        '/api/air-quality?lat=999&lng=1',
        '/api/reverse-geocode',
        '/api/reverse-geocode?lat=999&lng=80',
      ]) {
        const res = await fetch(`${baseUrl}${coordUrl}`);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: 'Valid lat and lng query parameters are required.',
        });
      }

      const emptyPlanRes = await fetch(`${baseUrl}/api/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(emptyPlanRes.status).toBe(400);
      expect(await emptyPlanRes.json()).toEqual({
        error: 'Invalid household profile payload.',
        details: {
          formErrors: [],
          fieldErrors: {
            profile: ['Invalid input: expected object, received undefined'],
          },
        },
      });

      const badProfileRes = await fetch(`${baseUrl}/api/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: {} }),
      });
      expect(badProfileRes.status).toBe(400);
      expect(await badProfileRes.json()).toEqual({
        error: 'Invalid household profile payload.',
        details: {
          formErrors: [],
          fieldErrors: {
            profile: [
              'Invalid input: expected string, received undefined',
              'Invalid input: expected number, received undefined',
              'Invalid input: expected number, received undefined',
              'Invalid input: expected array, received undefined',
              'Invalid option: expected one of "apartment"|"house"|"kutcha"',
              'Invalid option: expected one of "sealed"|"leaky"',
              'Invalid option: expected one of "lpg"|"induction"|"biomass"|"kerosene"',
              'Invalid option: expected one of "walk"|"bike"|"bus"|"car"|"two_wheeler"',
              'Invalid input: expected number, received undefined',
              'Invalid input: expected boolean, received undefined',
              'Invalid option: expected one of "0"|"500"|"5000"',
            ],
          },
        },
      });

      const emptyAuditRes = await fetch(`${baseUrl}/api/room-audit`, {
        method: 'POST',
        body: new FormData(),
      });
      expect(emptyAuditRes.status).toBe(400);
      expect(await emptyAuditRes.json()).toEqual({
        error: 'Upload a JPG/PNG room photo (max 5 MB) or select a demo room.',
      });

      const spoofForm = new FormData();
      spoofForm.append('photo', new Blob(['not a png'], { type: 'image/png' }), 'room.png');
      const spoofAuditRes = await fetch(`${baseUrl}/api/room-audit`, {
        method: 'POST',
        body: spoofForm,
      });
      expect(spoofAuditRes.status).toBe(400);
      expect(await spoofAuditRes.json()).toEqual({
        error: 'Only JPG and PNG room photos are supported.',
      });

      const textForm = new FormData();
      textForm.append('photo', new Blob(['hello'], { type: 'text/plain' }), 'note.txt');
      const textAuditRes = await fetch(`${baseUrl}/api/room-audit`, {
        method: 'POST',
        body: textForm,
      });
      expect(textAuditRes.status).toBe(400);
      expect(await textAuditRes.json()).toEqual({
        error: 'Only JPG and PNG room photos are supported.',
      });

      const unknownGetRes = await fetch(`${baseUrl}/api/does-not-exist`);
      expect(unknownGetRes.status).toBe(404);
      expect(await unknownGetRes.json()).toEqual({ error: 'Not found.' });

      const unknownPostRes = await fetch(`${baseUrl}/api/unknown/nested`, { method: 'POST' });
      expect(unknownPostRes.status).toBe(404);
      expect(await unknownPostRes.json()).toEqual({ error: 'Not found.' });
    });
  });
});
