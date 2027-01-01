# TCG Creator

An app for making your own creature trading cards, on a phone, tablet or computer.

- **Make a card:** name, picture, attack, defense, special ability, one or two of the 18 types, and rarity.
- **Collections:** sort cards into named groups. A new card goes into the collection that is open.
- **Get ideas:** AI can fill in the empty bits, suggest a new name or ability, or make up a whole card. Everything stays editable.
- **Add a picture:** draw on screen, add a photo of a paper drawing (with shadow clean-up), or generate one from a description, in full colour or as a sketch to colour in.
- **Print:** pick cards and save an A4 PDF, nine to a page at 63 × 88 mm, with cutting guides. The picture box can be left empty to draw in by hand, and there is an ink-saving outline style and a blank template.

## How it runs

The look follows Material Design 3. The page is plain HTML, CSS and JavaScript with no build step, served by GitHub Pages. Supabase holds the logins, cards and pictures, and runs the function that calls OpenAI.

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page |
| `config.js` | Which Supabase project to use |
| `card.js` | Types, rarities, the card template (sizes in mm) and the PDF |
| `store.js` | Signing in, saving, loading and asking the AI |
| `draw.js` | Drawing pad, photo fitting and clean-up, waiting for AI pictures |
| `app.js` | The screens |
| `supabase/migrations` | Tables, access rules, daily AI limits |
| `supabase/functions/tcg-ai` | Calls OpenAI. The prompts and picture style are here |
| `vendor` | jsPDF 2.5.2 and supabase-js 2.121.0 |

To change the template, edit `BOX` in `card.js`. Preview, library and print all use it.

## Setting up

1. Run the SQL in `supabase/migrations` and deploy the `tcg-ai` function.
2. In Supabase, add a user under Authentication, then let them in: `insert into tcg.members select id from auth.users where email = '...';`
3. Add an `OPENAI_API_KEY` secret under Edge Functions. Optional: `TCG_IMAGE_MODEL`, `TCG_IMAGE_QUALITY` (`low`, `medium`, `high`) and `TCG_TEXT_MODEL`.

Each login has its own private cards, collections and pictures. Deleting a user in Supabase deletes their cards too.

New members can make 5 AI pictures and get 50 ideas a day. Change that per person with `picture_limit` and `idea_limit` in `tcg.members` (0 turns it off). Everyone together can make 200 pictures a month, set in `tcg_pictures_left`.

## Tests

    node --experimental-strip-types test/ai.mjs
    OUT=/tmp node test/smoke.js      # needs Playwright; PHOTO=some.jpg also tests the photo step
