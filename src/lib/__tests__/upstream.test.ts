import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearTimetableCache,
  fetchStundenplan,
  getTimetableErrorStatus,
  TimetableAuthError,
  TimetableUnavailableError,
} from '../stundenplan';

const XML = `<?xml version="1.0" encoding="utf-8"?>
<WplanVp>
  <Kopf>
    <DatumPlan>Donnerstag, 12. November 2026</DatumPlan>
    <zeitstempel>12.11.2026, 07:12</zeitstempel>
  </Kopf>
  <Klassen>
    <Kl>
      <Kurz>5/1</Kurz>
      <Pl>
        <Std><St>1</St><Fa>MA</Fa><Le LeAe="LeGeaendert">MEY</Le><Ra>313</Ra><If>Vertretung für Hr. Knorr</If></Std>
        <Std><St>2</St><Fa FaAe="FaGeaendert">---</Fa><Le>---</Le><Ra>---</Ra><If>Deutsch entfällt</If></Std>
      </Pl>
    </Kl>
  </Klassen>
  <ZusatzInfo><ZiZeile>Unterrichtsschluss nach der 4. Stunde</ZiZeile></ZusatzInfo>
</WplanVp>`;

function stubFetch(response: () => Response | Promise<Response>) {
  const fetchMock = vi.fn().mockImplementation(async () => response());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('fetchStundenplan', () => {
  beforeEach(() => {
    clearTimetableCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses the plan and keeps the timestamp separate from the date', async () => {
    stubFetch(() => new Response(XML, { status: 200 }));

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(day.date).toBe('Donnerstag, 12. November 2026');
    expect(day.updatedAt).toBe('12.11.2026, 07:12');
    expect(day.dayNotes).toEqual(['Unterrichtsschluss nach der 4. Stunde']);
    expect(day.entries).toHaveLength(2);
    expect(day.entries[0]).toMatchObject({ teacher: 'MEY', teacherChanged: true, roomChanged: false });
    expect(day.entries[1]).toMatchObject({ subject: '---', subjectChanged: true });
    expect(day.availableClasses).toEqual(['5/1']);
    expect(day.availableTeachers).toEqual(['MEY']);
  });

  it('adds no times or lesson numbers when the XML has none', async () => {
    stubFetch(() => new Response(XML, { status: 200 }));

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(Object.keys(day.entries[0])).not.toContain('start');
    expect(Object.keys(day.entries[0])).not.toContain('end');
    expect(Object.keys(day.entries[0])).not.toContain('lessonId');
  });

  it('reads lesson times and the lesson number when the XML has them', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<WplanVp>
  <Kopf><DatumPlan>Donnerstag, 12. November 2026</DatumPlan></Kopf>
  <Klassen>
    <Kl>
      <Kurz>10/2</Kurz>
      <Pl>
        <Std><St>1</St><Beginn>7:30</Beginn><Ende>08:15</Ende><Fa>MA</Fa><Le>KNO</Le><Ra>313</Ra><Nr>244</Nr><If/></Std>
        <Std><St>2</St><Beginn>25:00</Beginn><Ende>09:05</Ende><Fa>DE</Fa><Le>AUE</Le><Ra>311</Ra><Nr/><If/></Std>
      </Pl>
    </Kl>
  </Klassen>
</WplanVp>`;
    stubFetch(() => new Response(xml, { status: 200 }));

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(day.entries[0]).toMatchObject({ hour: '1', start: '07:30', end: '08:15', lessonId: '244' });
    // invalid time and empty number are left out
    expect(day.entries[1]).not.toHaveProperty('start');
    expect(day.entries[1]).not.toHaveProperty('lessonId');
  });

  it('understands the mobile plan (VpMobil) and its period times', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<VpMobil>
  <Kopf><zeitstempel>11.12.2026, 08:41</zeitstempel><DatumPlan>Freitag, 11. Dezember 2026</DatumPlan></Kopf>
  <Klassen>
    <Kl>
      <Kurz>10/2</Kurz>
      <KlStunden>
        <KlSt ZeitVon="07:45" ZeitBis="08:30">1</KlSt>
        <KlSt ZeitVon="08:30" ZeitBis="09:15">2</KlSt>
      </KlStunden>
      <Pl>
        <Std><St>1</St><Fa>SPO</Fa><Le>BAU</Le><Ra>TH1</Ra><Nr>101</Nr><If/></Std>
        <Std><St>2</St><Fa FaAe="FaGeaendert">---</Fa><Le>---</Le><Ra>---</Ra><If>Englisch entfällt</If></Std>
      </Pl>
    </Kl>
  </Klassen>
  <ZusatzInfo><ZiZeile>Elternsprechtag</ZiZeile></ZusatzInfo>
</VpMobil>`;
    stubFetch(() => new Response(xml, { status: 200 }));

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261211');

    expect(day.date).toBe('Freitag, 11. Dezember 2026');
    expect(day.updatedAt).toBe('11.12.2026, 08:41');
    expect(day.dayNotes).toEqual(['Elternsprechtag']);
    expect(day.availableClasses).toEqual(['10/2']);
    expect(day.entries[0]).toMatchObject({ subject: 'SPO', start: '07:45', end: '08:30', lessonId: '101' });
    expect(day.entries[1]).toMatchObject({ subject: '---', subjectChanged: true, start: '08:30', end: '09:15' });
  });

  it('treats 404 as "no plan published"', async () => {
    stubFetch(() => new Response('', { status: 404 }));

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(day.entries).toEqual([]);
    expect(day.isWeekend).toBe(false);
  });

  it('marks weekend days without a plan', async () => {
    stubFetch(() => new Response('', { status: 404 }));
    expect((await fetchStundenplan('12345678', 'user', 'pass', '20261114')).isWeekend).toBe(true);
  });

  it('fails on server errors instead of showing an empty day', async () => {
    const fetchMock = stubFetch(() => new Response('', { status: 503 }));

    const result = fetchStundenplan('12345678', 'user', 'pass', '20261112');
    await expect(result).rejects.toBeInstanceOf(TimetableUnavailableError);
    await expect(result).rejects.toThrow('HTTP 503');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a single server error once', async () => {
    let call = 0;
    const fetchMock = stubFetch(() =>
      ++call === 1 ? new Response('', { status: 500 }) : new Response(XML, { status: 200 })
    );

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(day.entries).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a dropped connection once', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response(XML, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const day = await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(day.entries).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a timeout', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const fetchMock = vi.fn().mockRejectedValue(timeout);
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).rejects.toBeInstanceOf(
      TimetableUnavailableError
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry client errors', async () => {
    const fetchMock = stubFetch(() => new Response('', { status: 403 }));

    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).rejects.toThrow('HTTP 403');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports wrong credentials', async () => {
    stubFetch(() => new Response('', { status: 401 }));
    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).rejects.toBeInstanceOf(
      TimetableAuthError
    );
  });

  it('reports network failures as unreachable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).rejects.toBeInstanceOf(
      TimetableUnavailableError
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shares one upstream request between concurrent and repeated calls', async () => {
    const fetchMock = stubFetch(() => new Response(XML, { status: 200 }));

    await Promise.all([
      fetchStundenplan('12345678', 'user', 'pass', '20261112'),
      fetchStundenplan('12345678', 'user', 'pass', '20261112'),
    ]);
    await fetchStundenplan('12345678', 'user', 'pass', '20261112');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keys the cache by credentials', async () => {
    const fetchMock = stubFetch(() => new Response(XML, { status: 200 }));

    await fetchStundenplan('12345678', 'user', 'pass', '20261112');
    await fetchStundenplan('12345678', 'user', 'other-pass', '20261112');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    let status = 503;
    const fetchMock = stubFetch(() => new Response(status === 200 ? XML : '', { status }));

    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).rejects.toThrow();
    status = 200;
    await expect(fetchStundenplan('12345678', 'user', 'pass', '20261112')).resolves.toBeTruthy();
    // Two attempts for the failed load, one for the next request.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('never calls stundenplan24 for the demo school', async () => {
    const fetchMock = stubFetch(() => new Response('', { status: 500 }));
    const day = await fetchStundenplan('demo', 'x', 'x', '20261112');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(day.currentDateStr).toBe('20261112');
    expect(day.entries.length).toBeGreaterThan(0);
  });
});

describe('getTimetableErrorStatus', () => {
  it('maps error types to HTTP statuses', () => {
    expect(getTimetableErrorStatus(new TimetableAuthError())).toBe(401);
    expect(getTimetableErrorStatus(new TimetableUnavailableError())).toBe(502);
    expect(getTimetableErrorStatus(new Error('kaputt'))).toBe(500);
  });
});
