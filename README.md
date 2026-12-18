# Bolo Challan (બોલો ચલણ)

Voice billing for a Gujarati flour mill. The owner says
**"અઢીસો ચણાનો લોટ, બે કિલો ઘઉંનો લોટ"**, checks the two lines on screen and presses **Enter**.
The app saves a numbered challan he can send on WhatsApp with a UPI QR code, and adds it to the monthly report.

**Status:** v0.3.0, hardened for a field pilot: data safety, PIN lock, Google Drive backup, first-run setup, in-app help, problem reports and pilot metrics. Not yet tested in the shop or with a real microphone. **Read [PILOT.md](PILOT.md) before handing it over.**

## Run it

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. The first launch shows the setup screen. To fill the report with made-up sales, tap the version line at the bottom of **Settings** 5 times to show the developer tools, then choose **Load demo data**. Demo bills are numbered from 900001, marked DEMO, and removable in one tap.

```powershell
npm test
```

44 tests cover the parser, including every bug found in the pre-pilot review, plus money rounding, the monthly report, backup validation, UPI links, the offline file list, PIN hashing and the Drive upload rules. They need Node 18 or newer. There are no dependencies to install.

## Deploy for ₹0

```powershell
npm run build
```

This copies the app into `dist/`, fails if the service worker's offline list is missing a file, and stamps the service worker with a hash of every file, so any change reaches the phone as an update.

1. Push this folder to a GitHub repo, then go to **Settings → Pages → Source: GitHub Actions**. `.github/workflows/pages.yml` runs the tests, builds and publishes on every push to `main`.
2. On his Android phone, open the Pages URL in **Chrome** and choose **⋮ → Install app**.
3. Allow the microphone the first time he taps the mic.

Voice needs HTTPS and Chrome. GitHub Pages provides HTTPS. **Keep the URL fixed:** the data is stored per web address. The full hand-over checklist is in [PILOT.md](PILOT.md).

## The ₹0 stack

| Piece | Choice | Why |
|---|---|---|
| App | Plain HTML/CSS/JS, installable PWA | No build step, no Play Store fee, updates instantly |
| Speech to text | Chrome's Web Speech API, `gu-IN` | Free, no API key. Returns 3 guesses per utterance |
| Understanding the order | Own parser (`js/parser.js`) | Deterministic quantities, so no LLM guessing a number on a bill |
| Storage | IndexedDB on the phone | Works with no internet |
| Offline | Service worker | The app opens and bills offline. Only voice needs internet |
| Challan | Canvas-drawn PNG, sent through the phone's share sheet | No WhatsApp Business API cost |
| Payment | `upi://pay` QR generated in the browser ([qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT, vendored) | Customer scans and pays the exact amount |
| Report | Computed on the phone, SVG charts | No server |
| Hosting | GitHub Pages | Free HTTPS |

## How it works

**The loop:** speak (or type, or tap) → lines appear → anything uncertain is highlighted → Enter → challan saved → Enter → next bill.

**Parser rules.** These come from the RAG project: a wrong number on a bill is worse than asking again.

- **Quantities** are parsed by a small grammar, not a model:
  અઢીસો = 250 g, પાવ / પા = 250 g, અડધો = 500 g, પોણો = 750 g, સવા કિલો = 1.25 kg, દોઢ = 1.5, અઢી = 2.5, સાડા ત્રણ = 3.5, પોણા બે = 1.75,
  બસો / દોઢસો / સાડા ત્રણસો, "બે કિલો અઢીસો" = 2.25 kg, Gujarati digits, "250g", Gujlish ("adhiso besan") and Hindi ("dedh kilo").
  A bare number of 50 or more means grams (અઢીસો); under 50 means kilos (બે). The screen always shows which unit it chose. When it can't be sure, for example "પચાસ ઘઉં" (50 g or 50 kg?), grinding with no unit, or 250 typed with "kg" selected, it asks **"grams or kilos?"** with one tap for each.
  Money works too: "પચાસ રૂપિયાનો ચણાનો લોટ" is ₹50 worth at today's price.
- **Pairing quantities with items:** he may say the quantity first ("અઢીસો ચણા"), the item first ("ચણા અઢીસો"), mix the two, or start with a stray word ("હવે બે કિલો ઘઉં…"). The parser scores every possible pairing and keeps the one that leaves the least unexplained. "ચણા બે કિલો અઢીસો ઘઉં" becomes besan 2 kg + wheat 250 g, not besan 2.25 kg. If the pairing itself is unclear, every line of that part asks. The same item said twice ("અઢીસો ચણા… ના, પાંચસો ચણા") is flagged as a possible self-correction.
- **Items** are fuzzy-matched only against his own catalog. The matcher ignores spelling noise from the speech engine, such as long/short vowels, anusvara and "નો/ની" suffixes.
- **When unsure, it asks** instead of guessing. The cases are: unknown item, missing quantity, grams or kilos, a very large quantity, an unclear pairing, the same item twice, or a line that would come to ₹0. Each one blocks saving until he taps a choice or "Correct".
- **Speech alternatives:** Chrome returns up to 3 guesses. The parser keeps the one with the most clean lines, then the fewest doubtful ones, and on a tie keeps Chrome's own order. Extra lines from noise never win.

**It learns, carefully.** When he picks the item for a line the parser was unsure about ("જાર" → jowar), those words become an alias and match with no review next time. It learns only from lines that had their own quantity and a clear pairing, never words that already clearly mean another item, and never numbers. The toast offers **Undo**, and every alias can be edited under the item in Settings.

**The eval log is built in.** Every voice or typed line records what the parser guessed and what was finally saved. The report shows the share of lines that were right with no edits, flagged for checking, and corrected, plus the most common corrections. **Report → Eval log** exports it as JSON for an offline eval set.

**Bookkeeping rules:**
- Each challan line stores the price at the time of sale, so changing a price never rewrites old bills.
- Challan numbers come from a counter inside the save transaction and are never reused. Saving uses `add`, so a bill can never overwrite another.
- Amounts are computed in whole paise and rounded half up (0.7 kg × ₹45 = ₹31.50 → ₹32). The same item on two cart lines is rounded cumulatively, so the lines always add up to the total, and the total always equals the saved challan.
- Enter pressed twice, or a double tap, saves one challan.
- **Void** keeps the record and leaves it out of reports.
- The same item on two lines becomes one line on the challan.

**Access and Google backup (v0.3):**
- **PIN lock:** a 4-digit PIN, asked when the app opens and after 5 minutes without use. It is stored only as a salted PBKDF2 hash, and after 5 wrong tries each further try waits 30 seconds. An 8-digit recovery code, shown once, resets it. Recovery is by code and not by Google on purpose: Chrome on his phone is already signed in to his Google account, so a Google reset would let anyone holding the phone through.
- **Google Drive backup** (`js/gdrive.js`, no server): sign-in uses Google Identity Services' token flow, and backups go to the Drive **appDataFolder**, a hidden folder in *his* Drive that only this app can read. Each day has one gzipped file, and the newest 30 are kept. A phone with fewer bills than Drive never uploads over it and offers a restore instead, which also makes a new phone's first sign-in a one-tap recovery. Backups run from a tap (one a day, prompted by a banner) and quietly after each bill while Google's one-hour token lasts. Setup (a free OAuth client ID) is in [PILOT.md](PILOT.md) section 7. With no client ID, the feature is hidden.
- His data was never on the website: the public URL only delivers the app. Anyone else who opens it gets an empty app.

**Production safeguards (v0.2):**
- **Backups:** **Send backup** shares a `.txt` file through WhatsApp or Drive. Android's share sheet refuses `.json`; the content is JSON. A banner appears after 3 days without a backup. Restore checks the file, cleans any values that end up in the page, downloads a safety copy of the current data, then replaces everything in **one transaction**. Erase also downloads a safety copy first.
- **Storage:** the app asks Chrome for persistent storage, and Settings shows whether it was granted.
- **Offline and updates:** in production, the service worker serves every file from the installed version's cache, so all files always come from the same version and the app opens instantly on weak signal. A new version installs in the background as a complete set. A watchdog (`js/boot.js`) shows a reload screen if the app ever fails to start.
- **Problem reports:** **? → Report a problem** shares a `.txt` with the version, device, storage status, recent errors, and the last 60 spoken lines with all 3 speech guesses and what he saved.
- **Pilot metrics** in the report: median time per bill, and how lines were added (voice, typed or tapped).
- **Security:** a strict Content-Security-Policy (no inline scripts; only Google's sign-in and Drive API are allowed as outside sources), every value escaped when rendered, UPI IDs validated before a QR is drawn.
- **Phone details:** the Android Back button closes an open sheet instead of leaving the app.
- A month still in progress is compared with the *same days* of last month, not the whole month.

## Files

```
index.html            shell
css/app.css           design system + layout (mobile first, desktop 2-column)
js/parser.js          quantity grammar + catalog matching   <- the core
js/catalog.js         default items, aliases, SAMPLE prices
js/app.js             billing, history, report and settings screens
js/speech.js          Web Speech API wrapper
js/challan.js         receipt, PNG image, WhatsApp text, UPI QR, print
js/report.js          monthly numbers + charts + CSV + pilot metrics
js/db.js              IndexedDB (atomic save + atomic restore)
js/backup.js          backup build / validate / share
js/diagnostics.js     error log + "report a problem" file
js/config.js          app version, limits, Google client ID
js/lock.js            PIN lock screen, keypad, hashing, recovery code
js/gdrive.js          Google sign-in + Drive appDataFolder backup
js/boot.js            start-up watchdog
js/demo.js            made-up demo data
js/i18n.js            Gujarati / English strings
sw.js, manifest.webmanifest, icons/   PWA
scripts/build.mjs     build to dist/ with a content-hashed service worker
.github/workflows/pages.yml   test + build + deploy to GitHub Pages
tests/                parser tests + app tests (44)
PILOT.md              field-test guide
```

## Known limits (test these at the shop first)

- **Voice has not been tested in the shop.** Record 30–50 real orders with the chakki running and measure item and quantity accuracy before trusting it. A headset or push-to-talk may be needed.
- The Web Speech API only works in Chrome, needs internet, and is a black box Google can change. Typing and tapping are the fallback.
- **Data lives on one phone.** The backup reminder helps, but nothing is automatic. Syncing to a Google Sheet in his own account through Apps Script is the planned next step.
- The speech language options are Gujarati and English (India). The parser has no Devanagari number or item words yet, so Hindi is hidden.
- The "50 or more = grams" rule is a guess about how he speaks. Check it against his notebook, and watch how often "grams or kilos?" appears.
- A challan is not a GST invoice. Check with his accountant before printing tax details.
- Prices in `catalog.js` are samples.

## Next, only if he asks for them after 2–3 weeks of use

Google Sheets backup · customer ledger (ઉધાર / khata) with monthly statements · end-of-day summary · stock in vs flour out.
