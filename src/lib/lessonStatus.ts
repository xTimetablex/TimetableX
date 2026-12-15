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

/**
 * Does the clause before the keyword name another lesson, as in
 * "SPO XXX fällt aus" on a GEO lesson moved into that slot? Indiware writes
 * "<SUBJECT> <TEACHER> fällt aus" there: the other lesson is cancelled, this
 * one takes place. Only all-caps codes count, so "Mathe entfällt" or
 * "Unterricht fällt aus" still cancel the lesson itself.
 */
function namesOtherLesson(clause: string, keywordIndex: number, entry: TimetableEntry): boolean {
  const words = clause.slice(0, keywordIndex).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 2) return false;
  const [code, teacher] = words;
  if (!/^[A-ZÄÖÜ][A-ZÄÖÜ0-9]{1,5}$/.test(code)) return false;
  if (teacher !== undefined && !/^[A-ZÄÖÜ]{2,5}$/.test(teacher)) return false;
  // Names this lesson's own teacher ("RET fällt aus", "GEO RET" on GEO1): not another lesson.
  if (words.includes(entry.teacher)) return false;
  return code.toLowerCase() !== entry.subject.toLowerCase();
}

export function isCancelledEntry(entry: TimetableEntry): boolean {
  // Indiware blanks the subject of a cancelled lesson and flags it as changed.
  if (entry.subject === '---' && entry.subjectChanged) return true;

  const hasSubject = !!entry.subject && entry.subject !== '---';
  const parts = [entry.subject, ...(entry.info ?? '').split(/[;,]/)];
  return parts.some(part => {
    const lower = part.toLowerCase();
    return CANCELLED_KEYWORDS.some(keyword => {
      const i = lower.indexOf(keyword);
      return i >= 0 && !(hasSubject && namesOtherLesson(part, i, entry));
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
