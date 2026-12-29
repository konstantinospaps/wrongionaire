// Turns the party questions into supabase/seed.sql. Run: npm run seed
// The real party questions are private. Without them, the solo questions stand
// in, which is enough to play and test Party Mode on a local database.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const own = new URL('../supabase/questions/', import.meta.url)
const source = existsSync(own) ? 'supabase/questions' : 'src/data/questions'
const dir = new URL(`../${source}/`, import.meta.url)
const text = (value) => `'${String(value).replaceAll("'", "''")}'`
const rows = readdirSync(dir)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .flatMap((file) => JSON.parse(readFileSync(new URL(file, dir), 'utf8')))
  .map(
    (q) =>
      `  (${text(q.id)}, ${text(q.category)}, ${q.difficulty}, ${text(q.question)}, ` +
      `array[${q.answers.map(text).join(', ')}], ${q.correctAnswerIndex}, ${text(q.explanation)})`,
  )

writeFileSync(
  new URL('../supabase/seed.sql', import.meta.url),
  `-- Generated from ${source} by "npm run seed". Do not edit by hand.
insert into public.questions
  (id, category, difficulty, question, answers, correct_answer_index, explanation)
values
${rows.join(',\n')}
on conflict (id) do update set
  category = excluded.category, difficulty = excluded.difficulty, question = excluded.question,
  answers = excluded.answers, correct_answer_index = excluded.correct_answer_index,
  explanation = excluded.explanation, active = true;
`,
)
console.log(`Wrote ${rows.length} questions from ${source} to supabase/seed.sql`)
