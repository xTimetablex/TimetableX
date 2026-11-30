import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { z } from 'zod';
import { parseGermanDateStr } from '@/lib/date';
import { filterEntries } from '@/lib/filterEntries';
import { parseBasicAuth, unauthorizedResponse } from '@/lib/server/publicAuth';
import { fetchStundenplan, fetchWeekStundenplan, getTimetableErrorStatus } from '@/lib/stundenplan';
import { FilterMode, TimetableData } from '@/lib/types';

const QuerySchema = z.object({
  date: z.string().optional(),
  view: z.enum(['day', 'week']).optional(),
  class: z.string().optional(),
  room: z.string().optional(),
  teacher: z.string().optional(),
});

type Filter = { mode: FilterMode; value: string };

/** Private data behind Basic Auth: clients may keep it, but must revalidate it every time. */
const CACHE_CONTROL = 'private, no-cache';

function etagFor(body: unknown): string {
  return `W/"${createHash('sha256').update(JSON.stringify(body)).digest('base64url').slice(0, 27)}"`;
}

/** If-None-Match may list several tags (and weak/strong variants), or be `*`. */
function matchesEtag(header: string | null, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, '');
  return header.split(',').some(tag => tag.trim() === '*' || bare(tag) === bare(etag));
}

/**
 * JSON with an ETag. A client that sends the same tag back in `If-None-Match`
 * gets an empty `304 Not Modified` instead of the whole plan again.
 */
function jsonWithEtag(request: Request, body: unknown) {
  const etag = etagFor(body);
  const headers = { ETag: etag, 'Cache-Control': CACHE_CONTROL, Vary: 'Authorization' };
  if (matchesEtag(request.headers.get('if-none-match'), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return NextResponse.json(body, { headers });
}

function shapeDay(day: TimetableData, filter: Filter | null) {
  const entries = filter
    ? filterEntries(day.entries, filter.mode, filter.value, [])
    : day.entries.toSorted((a, b) => (parseInt(a.hour) || 0) - (parseInt(b.hour) || 0));

  return {
    // Kept in its original "<DatumPlan> (Aktualisiert: <zeitstempel>)" shape for API clients.
    date: day.updatedAt ? `${day.date} (Aktualisiert: ${day.updatedAt})` : day.date,
    dateStr: day.currentDateStr,
    ...(day.updatedAt ? { updatedAt: day.updatedAt } : {}),
    entries,
    ...(day.dayNotes ? { dayNotes: day.dayNotes } : {}),
    ...(day.isWeekend ? { isWeekend: day.isWeekend } : {}),
  };
}

export async function GET(request: Request) {
  const credentials = parseBasicAuth(request);
  if (!credentials) {
    return unauthorizedResponse();
  }

  const { searchParams } = new URL(request.url);
  const result = QuerySchema.safeParse({
    date: searchParams.get('date') ?? undefined,
    view: searchParams.get('view') ?? undefined,
    class: searchParams.get('class') ?? undefined,
    room: searchParams.get('room') ?? undefined,
    teacher: searchParams.get('teacher') ?? undefined,
  });

  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 });
  }

  const { date, view, class: classFilter, room: roomFilter, teacher: teacherFilter } = result.data;

  const filters: Filter[] = [];
  if (classFilter) filters.push({ mode: 'class', value: classFilter });
  if (roomFilter) filters.push({ mode: 'room', value: roomFilter });
  if (teacherFilter) filters.push({ mode: 'teacher', value: teacherFilter });

  if (filters.length > 1) {
    return NextResponse.json(
      { error: 'Nur einer von class, room oder teacher darf angegeben werden.' },
      { status: 400 }
    );
  }
  const filter = filters[0] ?? null;

  let dateStr: string | undefined;
  if (date) {
    const parsed = parseGermanDateStr(date);
    if (!parsed) {
      return NextResponse.json(
        { error: 'Ungültiges Datum (erwartet: T.M.JJJJ).' },
        { status: 400 }
      );
    }
    dateStr = parsed;
  }

  const { school, user, pass } = credentials;
  const filterField = filter ? { [filter.mode]: filter.value } : {};

  try {
    if (view === 'week') {
      const weekData = await fetchWeekStundenplan(school, user, pass, dateStr);
      return jsonWithEtag(request, {
        ...filterField,
        days: weekData.days.map(day => shapeDay(day, filter)),
      });
    }

    const dayData = await fetchStundenplan(school, user, pass, dateStr);
    return jsonWithEtag(request, {
      ...filterField,
      ...shapeDay(dayData, filter),
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    const status = getTimetableErrorStatus(e);
    if (status !== 401) Sentry.captureException(e);
    return NextResponse.json({ error: message || 'Interner Serverfehler.' }, { status });
  }
}
