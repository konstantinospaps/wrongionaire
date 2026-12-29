# Wrongionaire

**The quiz where the truth gets you nowhere.** A satirical game show for the browser: the winning answer is the one that fits the stereotype, never the fact. Play alone for a million Wrongs, or live with up to ten friends.

**[Play it now at wrongionaire.netlify.app](https://wrongionaire.netlify.app)**

[![The Wrongionaire title screen](docs/landing.jpg)](https://wrongionaire.netlify.app)

| Solo Mode | Party Mode | Defend yourself |
|---|---|---|
| ![A solo question beside the prize ladder](docs/solo.jpg) | ![A party answer being revealed to all players](docs/party-reveal.jpg) | ![A player on trial, with an objection buzzer](docs/trial.jpg) |
| 15 questions, a prize ladder and three lifelines | 2 to 10 players in one room, on their own devices | The room picks a culprit, who gets 30 seconds to talk |

## Features

- **Today's five.** A daily quiz with a theme for each day of the week, the same five questions for everybody, and a streak to keep. Here, for once, the true answer wins.
- **Two party games.** In the quiz, the stereotype wins. In "Who in this room?", the answers are the players: everyone votes in secret and the majority is right. Players can write their own questions for it, and there is an 18+ version.
- **Defend yourself.** When the room gangs up on someone, they get 30 seconds to talk their way out. The others can object, then judge in secret. The guilty wear a badge for the rest of the game.
- **Real-time rooms.** Join by code or invite link. Everyone gets the same question, the same answer order and the same deadline.
- **A server that referees.** Timing, scoring and turns are decided in the database, so a modified browser gains nothing.
- **Reconnection.** Reload mid-question and you return to your seat, score and locked answer. If the host disappears, the room passes to someone else.
- **Fresh questions.** Both modes deal questions the players have not seen first, then the ones seen longest ago.
- **Finishing touches.** Keyboard play, layouts for phones and desktops, synthesised sound effects and a shareable result card.

## Built with

React 19, TypeScript, Tailwind CSS 4, Motion and Vite. Party Mode runs on Supabase: Postgres, Realtime and anonymous sign-in. Tests use Vitest and Playwright.

## How Party Mode works

```mermaid
sequenceDiagram
    participant A as Ana's browser
    participant DB as Postgres functions
    participant B as Bo's browser
    A->>DB: submit_answer(question, choice)
    Note over DB: lock the room, check the clock,<br/>score and store the answer
    DB-->>A: new room state
    DB-->>B: broadcast on the room's private channel
    Note over A,B: the right answer is sent only at the reveal
```

There is no separate game server. The rules are Postgres functions in [`supabase/migrations`](supabase/migrations), and the browser displays the state they return.

- **Hidden answers.** Browsers have no access to any table. They can only call the game's functions, which send the right answer and other players' choices at the reveal and not before.
- **Secret votes.** In "Who in this room?", the server counts the votes and never tells anyone who voted for whom, not even after the reveal.
- **Races.** Each change locks its room first. One answer per player is a primary key, so twenty simultaneous clicks still count once.
- **Fair clocks.** Speed points use the time an answer reaches the server. Each device estimates its offset from the server's clock, so countdowns agree.
- **Missed messages.** Every state carries a version number, and a check-in every four seconds repairs whatever a dropped connection missed.
- **No forged messages.** Players can listen to their room's channel but cannot send on it. Removing a player moves the room to a new channel.

The client side of this is in [`src/party/RoomConnection.ts`](src/party/RoomConnection.ts).

## Run it

You need Node 20.19 or newer.

```sh
npm install
npm run dev
```

That is enough for Solo Mode. Party Mode also needs Docker, for a local Supabase:

```sh
cp .env.example .env
npm run seed
npm run supabase:start
npm run dev
```

**The live game's party questions are not in this repository**, because their answers would be readable by anyone playing. `npm run seed` uses the solo questions and a few [sample votes](supabase/who-in-this-room.example.json) in their place. The 18+ version borrows the same samples. To use your own, put JSON files with the same shape as [`src/data/questions`](src/data/questions) in `supabase/questions`, and votes in `supabase/who-in-this-room.json` and `supabase/who-in-this-room-18.json`. Git ignores them all. Then run it again.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Solo rules, lifelines, the daily quiz, the server clock and every question |
| `npm run test:party` | Rooms, timing, scoring, votes, trials, cheating and reconnection, with up to 16 simulated players |
| `npm run test:browser` | The real app in Chromium: solo, the daily quiz, phone layouts, and full games of the party modes |

The last two need the local Supabase from the steps above. The browser tests also need Chrome; set `CHROME` to its path if it isn't found.

## Where things are

| Path | Holds |
|---|---|
| `src/game` | Solo rules, as pure functions |
| `src/party` | The connection to a room |
| `src/components`, `src/screens` | The interface |
| `src/copy/en.ts` | All interface text, ready for other languages |
| `src/lib` | Sound, high scores and the share card |
| `supabase/migrations` | Tables, security and every multiplayer rule |

## Put it online

`npm run build` writes a static site to `dist`, which any host can serve. For Party Mode, create a Supabase project, then:

1. Turn on anonymous sign-ins under Authentication, Sign In / Providers.
2. Run the files in `supabase/migrations`, in order, then `supabase/seed.sql`, in the SQL editor.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env`, or in the host's settings, before building.
