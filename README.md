# Card maker

An app for making your own creature trading cards, on a phone, tablet or computer.

- **Make a card:** name, picture, attack, defense, attack move, special ability, one or two of the 18 types, and rarity.
- **Get ideas:** Claude can fill in the empty bits, suggest a new name, move or ability, or make up a whole card. Everything stays editable.
- **Add a picture:** draw on screen, add a photo of a paper drawing (with shadow clean-up), or have Claude draw one.
- **Print:** pick cards and save an A4 PDF, nine to a page at 63 × 88 mm, with cutting guides. The picture box can be left empty to draw in by hand, and there is an ink-saving outline style and a blank template.

## How it runs

It is a plain web page with no build step, hosted as a private Claude artifact. The artifact provides storage (`db` for cards, `assets` for pictures), Claude (`sample`) and saving the PDF (`downloads`). Opened anywhere else, it works for trying out, but nothing is saved and the Claude buttons are hidden.

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page |
| `card.js` | Types, rarities, the card template (sizes in mm) and the PDF |
| `store.js` | Saving and loading. Replace this file to move to another backend |
| `draw.js` | Drawing pad, photo fitting and clean-up, Claude's pictures |
| `app.js` | The screens |

To change the template, edit `BOX` in `card.js`. Preview, library and print all use it.

Claude's pictures are SVG drawings, so they look like cartoons rather than paintings.

## Test

Needs Playwright and `jspdf@2.5.2`:

    JSPDF=node_modules/jspdf/dist/jspdf.umd.min.js OUT=/tmp node test/smoke.js

Set `PHOTO=some.jpg` to test the photo step too.
