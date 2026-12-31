// LUÉN course. SELECT only.
// Test: reads reviewed rows straight from the Studio D1 (drafts are never returned).
// Production: reads the released copy in the site's own D1 (migration 0009); Studio is not bound there.
const LIMIT = 200;
const COURSES = [{ grade: 3, subject: '國語' }];

const parse = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };

export async function readReleased(db) {
  if (!db) return { connected: false, lessons: [], questions: [] };
  try {
    const lessons = await db.prepare('SELECT id,title,body FROM course_lessons ORDER BY sort,id LIMIT ' + LIMIT).bind().all();
    const rows = await db.prepare(
      'SELECT id,prompt,options_json,correct,explanation,hint FROM course_questions ORDER BY sort,id LIMIT ' + LIMIT
    ).bind().all();
    const questions = [];
    for (const r of rows.results || []) {
      const options = parse(r.options_json, []), i = r.correct;
      if (!Array.isArray(options) || options.length < 2 || !Number.isInteger(i) || i < 0 || i >= options.length) continue;
      questions.push({ id: r.id, prompt: r.prompt, options, correct: i, explanation: r.explanation, hint: r.hint });
    }
    return { connected: true, lessons: lessons.results || [], questions };
  } catch {
    return { connected: false, lessons: [], questions: [] };   // tables not created yet
  }
}

export async function readCourse(db, { grade, subject } = COURSES[0]) {
  if (!db) return { connected: false, lessons: [], questions: [] };
  const lessons = await db.prepare(
    "SELECT l.id,l.title,l.body FROM luen_lessons l JOIN luen_units u ON u.id=l.unit_id " +
    "WHERE u.grade=? AND u.subject=? AND u.stage='primary' AND l.status='published' " +
    'ORDER BY u.unit_order,l.id LIMIT ' + LIMIT
  ).bind(grade, subject).all();
  const rows = await db.prepare(
    "SELECT q.id,q.prompt,q.options_json,q.answer_json,q.hint FROM luen_questions q " +
    'JOIN luen_knowledge k ON k.id=q.knowledge_id JOIN luen_units u ON u.id=k.unit_id ' +
    "WHERE u.grade=? AND u.subject=? AND u.stage='primary' AND q.status='published' " +
    "AND q.interaction_type='choice' ORDER BY u.unit_order,q.id LIMIT " + LIMIT
  ).bind(grade, subject).all();
  const questions = [];
  for (const r of rows.results || []) {
    const options = parse(r.options_json, []), answer = parse(r.answer_json, {});
    const i = answer.correct_index;
    if (!Array.isArray(options) || options.length < 2 || !Number.isInteger(i) || i < 0 || i >= options.length) continue;
    questions.push({ id: r.id, prompt: r.prompt, options, correct: i, explanation: answer.explanation || '', hint: r.hint || '' });
  }
  return { connected: true, lessons: lessons.results || [], questions };
}
