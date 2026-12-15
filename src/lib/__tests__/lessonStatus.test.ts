import { describe, expect, it } from 'vitest';
import { getChangedFields, isCancelledEntry } from '../lessonStatus';
import { TimetableEntry } from '../types';

const lesson = (overrides: Partial<TimetableEntry> = {}): TimetableEntry => ({
  class: '5/1',
  hour: '1',
  subject: 'MA',
  teacher: 'KNO',
  room: '313',
  info: '---',
  ...overrides,
});

describe('isCancelledEntry', () => {
  it.each([
    'Mathe entfällt',
    'Unterricht entfaellt',
    'Sport fällt aus',
    'faellt aus',
    'Ausfall',
    'Entfall wegen Exkursion',
  ])('detects "%s"', info => {
    expect(isCancelledEntry(lesson({ info }))).toBe(true);
  });

  it('detects a blanked, changed subject', () => {
    expect(isCancelledEntry(lesson({ subject: '---', subjectChanged: true }))).toBe(true);
  });

  it('ignores another lesson cancelled in the info of a moved lesson', () => {
    // GEO moved from hour 1 into hour 6, where SPO is cancelled instead
    const moved = lesson({ subject: 'GEO', teacher: 'RET', subjectChanged: true, info: 'verlegt von St.1; SPO XXX fällt aus' });
    expect(isCancelledEntry(moved)).toBe(false);
    expect(isCancelledEntry(lesson({ subject: 'MA', info: 'Pin IRM fällt aus' }))).toBe(false);
    expect(isCancelledEntry(lesson({ subject: 'MA', info: 'EN, DE WER fällt aus' }))).toBe(false);
    // the lesson itself is named, or the slot is blank: cancelled
    expect(isCancelledEntry(lesson({ subject: 'EN', info: 'EN WER fällt aus' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: '---', info: 'SPO XXX fällt aus' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: '---', subjectChanged: true, info: 'GEO RET verlegt nach St.6' }))).toBe(true);
  });

  it('keeps a lesson cancelled when a code list or a single word names it', () => {
    // comma lists stay one clause and name this lesson
    expect(isCancelledEntry(lesson({ subject: 'EN', teacher: 'WER', info: 'EN, DE fällt aus' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: 'DE', teacher: 'KNO', info: 'EN, DE fällt aus' }))).toBe(true);
    // a single all-caps word is not a reference to another lesson
    expect(isCancelledEntry(lesson({ subject: 'MA', info: 'HEUTE entfällt' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: 'GEO', info: 'SPO fällt aus' }))).toBe(true);
    // the teacher code must end the run of codes
    expect(isCancelledEntry(lesson({ subject: 'MA', info: 'Heute Mathe entfällt' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: 'MA', teacher: 'KNO', info: 'Hr. KNO fällt aus' }))).toBe(true);
  });

  it('keeps a lesson cancelled when the info names its own teacher', () => {
    expect(isCancelledEntry(lesson({ subject: 'GEO', teacher: 'RET', info: 'RET fällt aus' }))).toBe(true);
    // course and subject names can differ: GEO1 vs. GEO
    expect(isCancelledEntry(lesson({ subject: 'GEO1', teacher: 'RET', info: 'GEO RET fällt aus' }))).toBe(true);
    expect(isCancelledEntry(lesson({ subject: 'GEO', teacher: 'RET', info: 'GEO1 RET fällt aus' }))).toBe(true);
  });

  it('does not flag regular lessons or substitutions', () => {
    expect(isCancelledEntry(lesson())).toBe(false);
    expect(isCancelledEntry(lesson({ info: 'Vertretung für Hr. Müller' }))).toBe(false);
    expect(isCancelledEntry(lesson({ subject: '---' }))).toBe(false);
  });
});

describe('getChangedFields', () => {
  it('only uses the XML change flags, not the info text', () => {
    // These texts used to trigger false "changed" highlights (r. / st. / statt).
    const entry = lesson({ info: 'Hr. Müller, selbst. Arbeiten, findet in Raum 204 statt' });
    expect(getChangedFields(entry)).toEqual({ hour: false, subject: false, teacher: false, room: false });
  });

  it('reports the flagged fields', () => {
    expect(getChangedFields(lesson({ roomChanged: true, teacherChanged: true }))).toEqual({
      hour: false,
      subject: false,
      teacher: true,
      room: true,
    });
  });
});
