// Turns the party questions into supabase/seed.sql. Run: npm run seed
// The live game's party questions are private. Without them, the solo questions
// and a few sample votes stand in, enough to play and test on a local database.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const pick = (own, standIn) => (existsSync(new URL(own, root)) ? own : standIn)
const quizSource = pick('supabase/questions/', 'src/data/questions/')
const voteSource = pick('supabase/who-in-this-room.json', 'supabase/who-in-this-room.example.json')
const dir = new URL(quizSource, root)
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

const votes = JSON.parse(readFileSync(new URL(voteSource, root), 'utf8')).map(
  (q) => `  (${text(q.id)}, 'Who in This Room?', 1, ${text(q.question)}, null, null, ${text(q.explanation)})`,
)

writeFileSync(
  new URL('../supabase/seed.sql', import.meta.url),
  `-- Generated from ${quizSource} and ${voteSource} by "npm run seed". Do not edit by hand.
insert into public.questions
  (id, category, difficulty, question, answers, correct_answer_index, explanation)
values
${[...rows, ...votes].join(',\n')}
on conflict (id) do update set
  category = excluded.category, difficulty = excluded.difficulty, question = excluded.question,
  answers = excluded.answers, correct_answer_index = excluded.correct_answer_index,
  explanation = excluded.explanation, active = true;
`,
)
console.log(`Wrote ${rows.length} quiz and ${votes.length} "Who in this room?" questions to supabase/seed.sql`)
