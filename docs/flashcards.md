# Local flashcard reviews

Open **Flashcards** in Migs Keys. This reviewer uses the same original facts and LilyPond illustrations as the Anki exports. It maintains its own review history; it does not read or synchronize an Anki collection.

## Choose a deck

**Deck settings** follows the category-and-direction approach in Bunny Geo. The default lesson limit follows the highest active/completed published lesson, capped at Lesson 12 while later lessons are being written. It includes earlier lessons as well as the current one. A manual limit and the full library are explicit alternatives.

**Add categories from later lessons automatically** grows a chosen starter set as later lessons introduce material in other categories. The app remembers the lesson where automatic progression began. The original starter set stays selected; categories with newly introduced course facts join as the lesson limit advances. Manual exclusions override this, so unchecking a category keeps it off. Turning automatic progression off freezes the current available selection. Clear categories and Staff notes only disable automatic additions; Select all enables all categories, still subject to the lesson limit. The current learner’s starter set begins at Lesson 6.

Check any combination of categories: treble staff notes, bass staff notes, staff basics, clefs, note values, rests, rhythm, keys, chords, expression, and later theory. Counts show how many cards are available under the chosen lesson limit and how many are prepared overall. Zero available means the category has no material within the current lesson limit. A checked category, or one included by automatic progression, can enter when that limit reaches its material. Unchecking a category excludes both its new and scheduled cards, but preserves all schedules and history. Re-enabling it restores the due cards. A saved empty category list intentionally means no cards; Select all restores the full set.

Question direction is a separate choice. Forward and reverse cards use independent IDs and schedules. Once one direction of a fact is reviewed, its sibling stays out for the rest of that Europe/Berlin study day. New-card selection is shuffled deterministically each day, across both directions, with one direction of each fact admitted at a time.

The default is 10 new cards per day across all categories, including categories switched during the day. Setting the limit to zero retains existing reviews. Reviews due now are offered before new cards; short learning/relearning repeats are also included when due. The Browse cards tab is a reference view and does not change the schedule.

## Answers and timing

- **Staff note → name:** enter the English letter and scientific octave, e.g. F4. Naming checks spelling and octave; typing an enharmonic equivalent does not count as naming the printed note.
- **Staff note → keyboard:** select a key on the on-screen piano or play it on the connected MIDI keyboard. The actual MIDI pitch, including octave, must match. Middle C is MIDI 60 = C4.
- **Reverse staff cards:** picture or draw the requested note on the named staff, then reveal the diagram and grade your recall.
- **Other theory:** type your answer, then check or compare it and use Again, Hard, Good or Easy. Short factual questions recognize explicitly authored answer variants, ignoring case and punctuation. Longer responses are compared by the learner; an unmatched wording is not automatically judged wrong. Written answers and match results are saved with the review. Diagram/drawing prompts also offer a text field for describing the answer, with Show answer available for mental recall.

Choosing Again, Hard, Good or Easy saves the review and immediately opens the next card. When the queue is empty, the session summary appears instead. Staff-note answers still show the automatically checked result before Next card, so a wrong note or timeout can be understood. Save failures stay on the current card with Retry; a successful retry also advances a self-rated card, without saving it twice.

Forward staff-note identification has an adjustable timer (default 5 seconds; Off is available). Correct answers are recorded as Good. Wrong notes, timeouts and giving up are recorded as Again. Other cards are untimed. Notation images preload before the attempt starts. Hiding the tab pauses an unanswered question; resuming starts a new attempt without a penalty for the interrupted attempt. Leaving the page abandons an unanswered attempt. Completed reviews are saved immediately, before the next card.

The server checks note answers and the elapsed deadline. It does not depend on the visual countdown alone. An attempt can be saved only once, including retries after a server restart. Concurrent stale attempts cannot overwrite a newer review. If a save fails, the answer remains available for an explicit retry. The interface does not silently advance after a failed save.

Clef identification and alternative names are separate facts: “Name this clef” accepts treble clef or G clef, while “The treble clef is also named after a letter” asks specifically for G clef. Equivalent cards cover bass/F clef. The native reviewer keeps identification and alias cards in the same sibling group, so they do not reveal each other during one day. Their card IDs and schedules remain separate. Existing card IDs are preserved.

## MIDI

Enable MIDI from the Keyboard input panel, grant browser permission, and choose an input. Web MIDI is available in supported browsers such as Chrome/Brave on the local server. Inputs are tracked as devices connect and disconnect. Only note-on messages with nonzero velocity answer a staff-note question; note-off, pedal and controller messages do not answer. Repeated note-on messages for a held key are ignored until release. Listeners are removed when leaving Flashcards.

MIDI answers do not require microphone access, an audio recording, an Anki add-on or an external service. No SysEx access is requested. This version checks individual pitches, not chord voicings, rhythm or expressive performance. Those can be additional question types later. Automated checks simulate the Web MIDI input event path; physical keyboard and cable setup still need checking with the learner's device.

[Web MIDI reference](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API)

## Scheduling and files

The server uses the pinned **ts-fsrs 5.4.2** dependency with its default FSRS-6 parameters, target retention 90%, fuzz disabled, learning steps 1 minute / 10 minutes, and relearning at 10 minutes. Button previews come from the same scheduler used for the saved result. Longer intervals use FSRS rather than a fixed multiplier. No per-user parameter optimization is performed yet.

[FSRS implementation](https://github.com/open-spaced-repetition/ts-fsrs)

- `content/anki/notes.json`: authored facts; each produces a forward card and, where provided, a separate reverse card.
- `content/anki/answers.json`: curated accepted variants for short factual answers; not a keyword-based semantic grader.
- `content/anki/media/`: original notation images, served through the existing media allowlist.
- `flashcards.mjs`: filtering, queues, timing/answer validation, FSRS and persistence.
- `public/flashcards.js`: study, category settings and browsing.
- `public/flashcard-input.js`: MIDI input and the on-screen answer keyboard.
- `data/flashcards.json`: settings, full scheduler state per card, and review history.
- `data/flashcards.previous.json`: the previous successful snapshot.

Writes are serialized, backed up, and atomically renamed. Runtime state is excluded from Git. The normal Export backup JSON includes a `flashcards` object. With the server stopped, it can be restored as `data/flashcards.json`; copy the complete `data/` directory to retain everything else too.

Run `npm ci` after cloning before starting the server. No frontend build is required.

## API

The server accepts only its loopback host and checks the local origin for writes. Mutations use JSON and the header `X-Migs-Local: 1`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/flashcards` | Catalogue, saved settings, selected queue IDs, counts, recent history |
| PUT | `/api/flashcards/settings` | Partial update of lesson limit, category IDs, automatic category progression, directions, daily limit, timer, input mode, optional song packs |
| POST | `/api/flashcards/start` | Start an eligible `cardId`; returns attempt ID, deadline seconds and rating interval previews |
| POST | `/api/flashcards/review` | Submit an attempt exactly once; returns result and next due time |
| GET | `/api/export` | Backup including flashcards and the rest of the course progress |

A note answer has `answer: {kind: "name", value: "F4"}` or `answer: {kind: "midi", value: 65}`. Giving up uses `outcome: "reveal"`; a timer expiry uses `outcome: "timeout"`. Recall cards can include `answer: {kind: "text", value: "Treble clef"}` and use `grade: "again" | "hard" | "good" | "easy"`. All review submissions include `attemptId` from start. A retry sends the same attempt ID.

## Checks

`npm test` covers lesson/category boundaries, all card identities and staff pitch mappings, FSRS learning and lapse transitions, exact octave checks, timers, sibling separation, daily limits, retry safety, concurrent reviews, saved settings, restart persistence and MIDI lifecycle.

`node scripts/check-flashcard-ui.mjs` runs headless Chrome against a temporary server and isolated review files. It checks typed answers, the on-screen piano, real countdown expiry, simulated MIDI events, self-rating, saved categories, browsing, export, route cleanup and small-screen layout. It prints a temporary screenshot folder. They also check that advancing lessons selects new categories while preserving manual exclusions. These tests never write the learner's review data.
