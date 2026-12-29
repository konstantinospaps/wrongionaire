// Turns the party questions into supabase/seed.sql. Run: npm run seed
// The live game's party questions are private. Without them, the solo questions
// and a few sample votes stand in, enough to play and test on a local database.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const pick = (own, standIn) => (existsSync(new URL(own, root)) ? own : standIn)
const read = (file) => JSON.parse(readFileSync(new URL(file, root), 'utf8'))
const quizSource = pick('supabase/questions/', 'src/data/questions/')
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

// The 18+ version borrows the ordinary sample votes when it has none of its own.
const samples = 'supabase/who-in-this-room.example.json'
const vote = (file, category) =>
  read(pick(`supabase/${file}.json`, samples)).map(
    (q) => `  (${text(existsSync(new URL(`supabase/${file}.json`, root)) ? q.id : `${file}-${q.id}`)}, ${text(category)}, 1, ${text(q.question)}, null, null, ${text(q.explanation)})`,
  )
const votes = [
  ...vote('who-in-this-room', 'Who in This Room?'),
  ...vote('who-in-this-room-18', 'Who in This Room? 18+'),
]

const seats = read(pick('supabase/hot-seat.json', 'supabase/hot-seat.example.json')).map(
  (q) => `  (${text(q.id)}, 'The Hot Seat', 1, ${text(q.question)}, array[${q.lies.map(text).join(', ')}], null, '')`,
)

// The solo questions ship with the website. The leaderboard only needs their key.
const solo = new URL('src/data/questions/', root)
const key = readdirSync(solo)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .flatMap((file) => JSON.parse(readFileSync(new URL(file, solo), 'utf8')))
  .map((q) => `${q.id}:${q.correctAnswerIndex}`)
// Parts of words that leaderboard names may not contain. The live list is private and optional.
const blockedFile = 'supabase/blocked-names.json'
const blocked = existsSync(new URL(blockedFile, root)) ? read(blockedFile) : []

// Rows may still be referenced by past games, so retired questions stay, unused.
// The list of their ids is optional.
const retiredFile = 'supabase/retired-questions.json'
const retired = existsSync(new URL(retiredFile, root)) ? read(retiredFile) : []

writeFileSync(
  new URL('../supabase/seed.sql', import.meta.url),
  `-- Generated from ${quizSource} and the other question files by "npm run seed". Do not edit by hand.
insert into public.questions
  (id, category, difficulty, question, answers, correct_answer_index, explanation)
values
${[...rows, ...votes, ...seats].join(',\n')}
on conflict (id) do update set
  category = excluded.category, difficulty = excluded.difficulty, question = excluded.question,
  answers = excluded.answers, correct_answer_index = excluded.correct_answer_index,
  explanation = excluded.explanation, active = true;

${retired.length ? `update public.questions set active = false where id in (${retired.map(text).join(', ')});\n` : ''}
insert into private.solo_key (id, correct)
select split_part(k, ':', 1), split_part(k, ':', 2)::smallint from unnest(string_to_array('${key.join(' ')}', ' ')) k
on conflict (id) do update set correct = excluded.correct;
${blocked.length ? `\ninsert into private.blocked_names (part) select unnest(string_to_array('${blocked.join(' ')}', ' ')) on conflict do nothing;\n` : ''}`,
)
console.log(`Wrote ${rows.length} quiz, ${votes.length} "Who in this room?" and ${seats.length} hot seat questions to supabase/seed.sql`)
