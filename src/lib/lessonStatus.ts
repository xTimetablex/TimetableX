import { TimetableEntry } from './types';

// Lower-case fragments that mark a lesson as cancelled. "entfäll"/"entfaell"
// catch "entfällt", which "entfall" alone does not match (ä ≠ a).
const CANCELLED_KEYWORDS = [
  'ausfall',
  'entfall',
  'entfäll',
  'entfaell',
  'fällt aus',
  'faellt aus',
  'fällt weg',
  'faellt weg',
  'cancel',
];

// A subject, course or teacher code as Indiware writes it in the info ("SPO",
// "GEO1", "Pin", "XXX"). Words with dots ("Hr.", "St.1") or longer words
// ("Mathe" is still one, "Unterricht" is not) end a run of codes.
const CODE = /^[A-ZÄÖÜ][A-Za-zÄÖÜäöü0-9]{1,5}$/;
const ALL_CAPS = /^[A-ZÄÖÜ][A-ZÄÖÜ0-9]+$/;
// "GEO1" (course) and "GEO" (subject) name the same lesson
const baseCode = (code: string) => code.toLowerCase().replace(/\d+$/, '');

/**
 * Do the codes right before the keyword name other lessons, as in
 * "SPO XXX fällt aus" on a GEO lesson moved into that slot? Indiware writes
 * "<SUBJECT> <TEACHER> fällt aus" there: the other lesson is cancelled, this
 * one takes place. It needs at least two codes ending in an all-caps teacher
 * code, so "HEUTE entfällt", "Mathe entfällt" or "Unterricht fällt aus" still
 * cancel the lesson itself. A list naming this lesson's subject, course or
 * teacher ("EN, DE fällt aus" on EN, "RET fällt aus" on RET's lesson) does too.
 */
function namesOtherLessons(before: string, entry: TimetableEntry): boolean {
  const tokens = before.split(/[\s,/+]+/).filter(Boolean);
  const codes: string[] = [];
  for (let i = tokens.length - 1; i >= 0 && CODE.test(tokens[i]); i--) codes.unshift(tokens[i]);
  if (codes.length < 2 || !ALL_CAPS.test(codes[codes.length - 1])) return false;
  const own = baseCode(entry.subject);
  return !codes.some(code => code === entry.teacher || baseCode(code) === own);
}

export function isCancelledEntry(entry: TimetableEntry): boolean {
  // Indiware blanks the subject of a cancelled lesson and flags it as changed.
  if (entry.subject === '---' && entry.subjectChanged) return true;

  const hasSubject = !!entry.subject && entry.subject !== '---';
  // Clauses are separated by ";" ("verlegt von St.1; SPO XXX fällt aus").
  // Commas stay inside a clause: they separate codes ("EN, DE fällt aus").
  const parts = [entry.subject, ...(entry.info ?? '').split(';')];
  return parts.some(part => {
    const lower = part.toLowerCase();
    return CANCELLED_KEYWORDS.some(keyword => {
      const i = lower.indexOf(keyword);
      return i >= 0 && !(hasSubject && namesOtherLessons(part.slice(0, i), entry));
    });
  });
}

/**
 * Which fields of a lesson differ from the regular plan. These come only from
 * the XML's `*Ae` attributes: guessing from the free-text info (as this app
 * once did) flagged e.g. "Hr." as a room change and "selbst." as a time change.
 */
export function getChangedFields(entry: TimetableEntry) {
  return {
    hour: !!entry.hourChanged,
    subject: !!entry.subjectChanged,
    teacher: !!entry.teacherChanged,
    room: !!entry.roomChanged,
  };
}

export function hasInfo(entry: TimetableEntry): boolean {
  return !!entry.info && entry.info !== '---';
}
