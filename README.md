# Bolo Challan (બોલો ચલણ)

Voice billing for a Gujarati flour mill. The owner says
**"હેલો, અઢીસો ચણાનો લોટ, બે કિલો ઘઉંનો લોટ, બસ"** and the bill is saved, with no tap and no keyboard.
(Tapping the mic per order and pressing **Enter** still work.)
The app saves a numbered challan he can send on WhatsApp with a UPI QR code, and adds it to the monthly report.
He can also say who is buying (**"રમેશભાઈ ખાતે"**): the app keeps each customer's ઉધાર (credit) balance, takes payments and sends WhatsApp reminders.

**Status:** v0.5.3, hardened for a field pilot: hands-free voice commands (items said again add up, nothing left to tap), items named once with their other names generated, customers and credit ledger, data safety, PIN lock, Google Drive backup, delete all data, first-run setup, in-app help, problem reports and pilot metrics. Not yet tested in the shop or with a real microphone. **Read [PILOT.md](PILOT.md) before handing it over.**

## Run it

```powershell
python -m http.server 5173
```

Then open http://localhost:5173. The first launch shows the setup screen. To fill the report with made-up sales, tap the version line at the bottom of **Settings** 5 times to show the developer tools, then choose **Load demo data**. Demo bills are numbered from 900001, marked DEMO, and removable in one tap.

```powershell
npm test
```

94 tests cover the parser and every name in the catalog, the spoken commands, the cart (an item said again adds to its line), the other-names generator (never a name another item answers to), including every bug found in the pre-pilot review, plus money rounding, the monthly report, backup validation, UPI links, the offline file list, PIN hashing, the Drive upload rules, customer-name matching across Gujarati and English spellings, and customer balances. They need Node 18 or newer. There are no dependencies to install.

## Deploy for ₹0

```powershell
npm run build
```

This copies the app into `dist/`, fails if the service worker's offline list is missing a file, and stamps the service worker with a hash of every file, so any change reaches the phone as an update.

It is hosted in two places, both free, both rebuilt on every push to `main`:
- **Vercel:** https://bolo-challan.vercel.app. `vercel.json` runs the tests, builds `dist/`, never caches `sw.js`, and adds basic security headers. `.vercelignore` keeps local files (`.claude/`, `.env*`) out of the upload. The project is linked to this GitHub repo, so a push deploys; `vercel deploy --prod` deploys the working folder by hand.
- **GitHub Pages:** https://jhanmodi.github.io/bolo-challan/. `.github/workflows/pages.yml` runs the tests, builds and publishes.

1. On his Android phone, open **one** of the URLs in **Chrome** and choose **⋮ → Install app**.
2. Allow the microphone the first time he taps the mic.

Voice needs HTTPS and Chrome; both hosts provide HTTPS. **Keep the URL fixed:** the data is stored per web address, so bills made on the Vercel URL don't show on the GitHub Pages one, or the other way round. To move to the other URL, back up (Google Drive or the backup file) and restore there. Google sign-in works only on the addresses listed in the OAuth client (see [PILOT.md](PILOT.md) section 7). The full hand-over checklist is in [PILOT.md](PILOT.md).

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

**The loop:** speak (or type, or tap) → lines appear, one per item → anything missing is asked out loud → Enter (or **બસ**) → challan saved → next bill.

**Parser rules.** These come from the RAG project: a wrong number on a bill is worse than asking again.

- **Quantities** are parsed by a small grammar, not a model:
  અઢીસો = 250 g, પાવ / પા = 250 g, અડધો = 500 g, પોણો = 750 g, સવા કિલો = 1.25 kg, દોઢ = 1.5, અઢી = 2.5, સાડા ત્રણ = 3.5, પોણા બે = 1.75,
  બસો / દોઢસો / સાડા ત્રણસો, "બે કિલો અઢીસો" = 2.25 kg, Gujarati digits, "250g", Gujlish ("adhiso besan") and Hindi ("dedh kilo").
  A bare number of 50 or more means grams (અઢીસો); under 50 means kilos (બે). The screen always shows which unit it chose. "પચાસ ઘઉં" (50 g or 50 kg?) is counted as 50 g and the screen says so: **કિલો** said next makes it 50 kg. Grinding with no unit is kilos, because it comes by the sack.
  "About" numbers count as the number: પાંચેક કિલો = 5 kg, એકાદ = 1.
  Money works too: "પચાસ રૂપિયાનો ચણાનો લોટ" is ₹50 worth at today's price.
- **Pairing quantities with items:** he may say the quantity first ("અઢીસો ચણા"), the item first ("ચણા અઢીસો"), mix the two, or start with a stray word ("હવે બે કિલો ઘઉં…"). The parser scores every possible pairing and keeps the one that leaves the least unexplained. "ચણા બે કિલો અઢીસો ઘઉં" becomes besan 2 kg + wheat 250 g, not besan 2.25 kg. The same item said twice, in one sentence or two, adds up.
- **Items** are fuzzy-matched only against his own catalog. The matcher ignores spelling noise from the speech engine, such as long/short vowels, anusvara and "નો/ની" suffixes. Each item lists the names people actually use: jowar is also **જાર** (most of Saurashtra), જુઆર, જોવાર, જ્વાર, જુવારી, જોંધળા, juar, jowari, jondhla and ज्वार; a carry bag is also ઝભલું or કોથળી; grinding is also દળાઈ or પીસાઈ; and the Hindi names are there for every flour. A test checks that no name is claimed by two items.
- **Nothing is left for him to tap** (v0.5.1, after the owner asked for fewer buttons). A line goes on the bill only with an item and a quantity:
  - an item with no quantity ("ઘઉં") asks **"ઘઉંનો લોટ — કેટલો?"** and takes the next thing he says as the quantity;
  - a quantity with a word it doesn't know ("બે કિલો ટમટમ") asks **"કઈ વસ્તુ?"**; the answer adds the line and teaches the word;
  - an item it is unsure of goes on as its best guess, with the words it heard shown under the line; **એડિટ જુવાર** moves it;
  - a large quantity or an unclear pairing is taken as heard.
  An unanswered question is dropped after 15 seconds and the screen says so.
- **Speech alternatives:** Chrome returns up to 5 guesses. The parser keeps the one with the most clean lines, then the fewest doubtful ones, and on a tie keeps Chrome's own order. Extra lines from noise never win.

**It learns, carefully.** When he names the item for words it couldn't place ("બે કિલો ટમટમ" … "બાજરી"), or moves an unsure line with **એડિટ**, those words become an alias and match straight away next time. It learns only from lines that had their own quantity and a clear pairing, never words that already clearly mean another item, and never numbers. The toast offers **Undo**, and every alias can be edited under the item in Settings.

**New items name themselves** (`js/names.js`). A new item has one **Name** field, typed in Gujarati or English letters, whichever is easier ("લોચો" or "Locho"). In Settings → Items, **બીજાં નામ બનાવો** ("Generate other names") fills in the other ways it gets said; if he saves without pressing it, a new or renamed item gets them anyway. No internet or AI service is used. The names come from four sources:
- **Known things:** over 40 things a chakki grinds or a flour shop sells, with their Gujarati, Hindi and English names: હળદર → haldi, turmeric, हल्दी; રાજગરો → rajgira, amaranth; લોચો → locho, locha. Only a whole name counts: "Methi Gota" doesn't get "fenugreek", and "Sev Mamra" doesn't get mamra's names. A known thing typed in English ("Puffed rice") is read from its Gujarati name (મમરા).
- **Accents and mishearings, by rule:** aspirated letters heard plain (ઘ/ગ, ભ/બ…), ણ/ન, ળ/લ, શ/સ, a dropped વ (જુવાર/જુઆર), ુ/ો in the first syllable, masculine and plural endings (બાજરો/બાજરા), મકાઈ/મકાય, Kathiyawadi છ→સ and Surti સ→હ. Each word of a two-word name gets its turn ("મેથી ગોટા", "મેથી ગોતા", "Methi Goto").
- **A Gujarati word in English letters** as people type it ("હળદર" → haldar, "મરચું" → marchun).
- **A name typed in English letters**, in the Gujarati letters Chrome writes when it hears it, with t/d read both ways (ત/ટ, દ/ડ), l as લ or ળ, and joined letters ("Dhokla" → ધોકલા, ઢોકળા; "Patra" → પાતરા, પાત્રા), plus the other endings ("Locho" → Locha, Lochu, લોચા, લુચો). An item that also has a Gujarati name keeps its English name as English: "gram flour" is never spelled in Gujarati.

A name is left out when the matcher already hears it (spellings that differ only in long/short vowels, doubled letters or "aa/ee/oo" are one name to the matcher, so they aren't stored), when it is a number or unit word ("છ" is six), or when it even sounds like another item, so a new item can't take words from the old ones. New names show in green with an × to remove; at most 20 are added. Renaming an item keeps the old name as an other name, so he can still say it.

**The eval log is built in.** Every voice or typed utterance records what the parser guessed and what was finally saved (an item said twice is two entries). The report shows the share of lines that were right with no edits, flagged for checking, and corrected, plus the most common corrections. **Report → Eval log** exports it as JSON for an offline eval set.

**Bookkeeping rules:**
- Each challan line stores the price at the time of sale, so changing a price never rewrites old bills.
- Challan numbers come from a counter inside the save transaction and are never reused. Saving uses `add`, so a bill can never overwrite another.
- Amounts are computed in whole paise and rounded half up (0.7 kg × ₹45 = ₹31.50 → ₹32). The cart total always equals the saved challan.
- Enter pressed twice, or a double tap, saves one challan.
- **Void** keeps the record and leaves it out of reports.
- An item said again adds to its line (`js/cart.js`), so the cart has one line per item, like the challan.

**Hands-free billing (v0.5):** the owner asked to use the app by speaking only.
- **Commands** (`js/commands.js`): **હેલો** opens a bill, then every item, then **બસ** ("that's all"). **કસ્ટમર …** names the customer, **પેમેન્ટ …** sets રોકડા / યુપીઆઈ / ઉધાર, **એડિટ ઘઉં ત્રણ કિલો** changes a line already on the bill (**એડિટ ચણા કાઢો** removes it, **એડિટ છેલ્લું કાઢો** takes off the last thing said, so "+1 કિલો" comes off and the rest of the line stays), **કેન્સલ** drops the bill with Undo. They can come one per breath or all in one ("હેલો બે કિલો ઘઉં કસ્ટમર રમેશભાઈ પેમેન્ટ ઉધાર બસ"), and a command word alone ("કસ્ટમર" … pause … "રમેશભાઈ") takes the next utterance. With the speech language set to Gujarati, Chrome writes these English words in Gujarati letters ("કસ્ટમર", "પેમેન્ટ"), and both spellings are listed. "બસ ગ્રામ" is read as બસો (200 g), not as "that's all".
- **Listening:** the first tap on the mic grants the permission and starts it. After that he never needs to tap: it starts by itself whenever the bill screen opens, the app comes back to the front, or the screen is turned on again, and **હેલો** opens a bill. A tap still opens a bill, and a tap while listening switches it off until the app is opened again. The recogniser runs one utterance at a time and restarts after each one; this behaves the same on Android and desktop, unlike Chrome's continuous mode. The screen is kept awake (Wake Lock). On the charger it stays awake all day (Battery Status API). On battery the app stops holding the screen after 20 quiet minutes, but keeps listening while the screen is lit, and speech holds it again. Locking (PIN) switches the mic off and lets the screen sleep. Billing starts only after the PIN is typed, and then the mic listens again without a tap. A web page can't hear while the screen is off; that would need a native app.
- **Shop noise:** between bills only command words count, because the phone hears everyone. A line with neither a sure item nor a real quantity ("કેમ છો", "પાંચ વાગે આવજે") is dropped, a name without "કસ્ટમર" is used only when it surely matches a saved customer, and a bill nobody speaks to for 3 minutes stops taking talk as items.
- **Saving:** after **બસ** the bill saves itself 5 seconds later, or 2 seconds if a payment was said, so **કસ્ટમર** and **પેમેન્ટ** can still follow, which is the order the owner speaks in. Speech pauses the countdown and each command restarts it. **બસ** again, or **હમણાં સેવ**, saves at once, and **રાહ જુઓ** holds it. Credit with no customer stops it and says **કસ્ટમર …**, and a question still waiting ("કેટલો?") holds it until answered or dropped. A new-customer question takes **હા / ના** or one of the names offered.
- **Edit** first matches only the items already on the bill, so "ઘઉં" can only mean the wheat line, unless the words clearly name another item. An item that isn't on the bill moves the newest line the app was unsure of (and learns those words), or is added as a new line.
- **Feedback without looking:** short tones (`js/cues.js`) for bill opened, line added, needs you, saved and removed. They are tones, not speech, so the mic never transcribes them. The screen shows what to say next and the five commands.
- Settings → Voice → **હાથ લગાડ્યા વગર બિલ** switches back to one tap per order. Typed text uses the same commands, and there **બસ** saves at once.

**Customers and ઉધાર (v0.4):**
- **Saying the customer.** After the items he says the name on the same mic: "રમેશભાઈ" alone, with a payment word ("રમેશભાઈ ખાતે", "ઉધાર કિરણબેન", "રોકડા"), or in the same sentence as the order ("બે કિલો ઘઉં રમેશભાઈ ખાતે"). A payment word with no name sets the payment and asks for the name. The cart also has its own small mic and a searchable picker.
- **Name matching** (`js/customers.js`) compares Gujarati and English spellings after transliteration, so "Ramesh" finds "રમેશભાઈ પટેલ". Honorifics (ભાઈ, બેન) and endings (નું, ને) are ignored, and a first name alone is enough when only one customer has it. A confident match is set straight away. Anything else asks **"નવો ગ્રાહક ઉમેરવો છે?"**, with the name filled in and close matches offered as one-tap choices. Two customers named Ramesh always ask. When he picks a customer for misheard words, those words become that customer's alias, unless they also sound like someone else.
- **Dues** = the old balance from his paper ledger (entered once) + ઉધાર bills − payments received. A credit bill can't be saved without a customer. Each credit challan stores the balance before it, so the receipt, WhatsApp text and image show "પાછલું બાકી / કુલ બાકી" as they were that day. Voided bills and payments drop out of the balance and stay visible, struck through. "Due since" counts from the oldest unpaid bill.
- **Customers screen:** total to collect, received and given on credit this month, and dues older than 30 days. The list sorts by dues, most recent, biggest buyers or name. Each customer's page has the balance, **જમા લો** (cash or UPI, any past date, with a WhatsApp receipt), a **WhatsApp reminder** with the amount and his UPI ID, a new bill for that customer, a call button, lifetime and monthly totals, the last 6 months, favourite items, payment mix, how often they come, and the ledger with a running balance.
- Bills from v0.3 that had a typed customer name are linked to customer records the first time v0.4 opens. Backups include customers and payments, and older backup files still restore.

**Access and Google backup (v0.3):**
- **PIN lock:** a 4-digit PIN, asked when the app opens and after 5 minutes without use. It is stored only as a salted PBKDF2 hash, and after 5 wrong tries each further try waits 30 seconds. An 8-digit recovery code, shown once, resets it. Recovery is by code and not by Google on purpose: Chrome on his phone is already signed in to his Google account, so a Google reset would let anyone holding the phone through.
- **Google Drive backup** (`js/gdrive.js`, no server): sign-in uses Google Identity Services' token flow, and backups go to the Drive **appDataFolder**, a hidden folder in *his* Drive that only this app can read. Each day has one gzipped file, and the newest 30 are kept. A phone with fewer bills than Drive never uploads over it and offers a restore instead, which also makes a new phone's first sign-in a one-tap recovery. Backups run from a tap (one a day, prompted by a banner) and quietly after each bill while Google's one-hour token lasts. Setup (a free OAuth client ID) is in [PILOT.md](PILOT.md) section 7. With no client ID, the feature is hidden.
- **Delete all data** (Settings → Data): erases everything on the phone and, when Google is linked, every file in the app's Drive folder.
  - **Check first:** it asks for the PIN, with the lock screen's 5 tries and 30-second wait, or a second "are you sure" when no PIN is set. **Download a copy first** is offered beside it.
  - **Google before the phone:** Google gets its own tap, because its sign-in window opens only from one. All the files are deleted and the app's access to his Drive is revoked. Only then is the phone erased.
  - **If Google fails** (no internet, an error), the phone keeps everything and he can try again, or choose **Delete from this phone only**, which says the Google backups stay.
  - **On the phone:** all five database tables are cleared, and only the `bolo-` keys are removed from local storage, so other pages on the same github.io site keep theirs. The app then reloads to the setup screen and says what was deleted.
  - **Files outside the app,** downloaded or shared on WhatsApp, are not touched, and the sheet says so.
- His data was never on the website: the public URL only delivers the app. Anyone else who opens it gets an empty app.

**Production safeguards (v0.2):**
- **Backups:** **Send backup** shares a `.txt` file through WhatsApp or Drive. Android's share sheet refuses `.json`; the content is JSON. A banner appears after 3 days without a backup. Restore checks the file, cleans any values that end up in the page, downloads a safety copy of the current data, then replaces everything in **one transaction**. Erase also downloads a safety copy first.
- **Storage:** the app asks Chrome for persistent storage, and Settings shows whether it was granted.
- **Offline and updates:** in production, the service worker serves every file from the installed version's cache, so all files always come from the same version and the app opens instantly on weak signal. A new version installs in the background as a complete set. The app looks for one each time it comes back to the front, and restarts into it the next time it goes to the background, but never mid-bill. Settings shows `v<APP_VERSION> · <build hash>`. A watchdog (`js/boot.js`) shows a reload screen if the app ever fails to start.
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
js/app.js             billing, history, customers, report and settings screens
js/customers.js       customer-name matching, dues, payments, customer analytics
js/cart.js            the bill being made: one line per item, each utterance kept for the eval log
js/names.js           "other names" for new items: known names, accent spellings, English letters
js/commands.js        spoken commands: Hello / Customer / Payment / Edit / bas / Cancel
js/cues.js            short tones for hands-free billing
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
tests/                parser, cart, names, app, customer and command tests (94)
PILOT.md              field-test guide
```

## Known limits (test these at the shop first)

- **Voice has not been tested in the shop.** Record 30–50 real orders with the chakki running and measure item and quantity accuracy before trusting it. A headset or push-to-talk may be needed.
- **Hands-free has only been tested with a simulated speech engine.** On his phone, check:
  - whether Android plays a start sound each time the mic restarts;
  - how much battery and mobile data an hour of listening uses;
  - how Chrome spells "Customer", "Payment" and "Edit" in Gujarati. Add any new spelling to `js/commands.js`.
- Between "હેલો" and "બસ", a customer saying an order out loud can add it to the bill too. Talk with no item or no real quantity is dropped, but "બે કિલો ઘઉં આપજો" is an order whoever says it.
- The Web Speech API only works in Chrome, needs internet, and is a black box Google can change. Typing and tapping are the fallback.
- **Data lives on one phone.** The backup reminder helps, but nothing is automatic. Syncing to a Google Sheet in his own account through Apps Script is the planned next step.
- The speech language options are Gujarati and English (India). The parser has no Devanagari number or item words yet, so Hindi is hidden.
- The "50 or more = grams" rule is a guess about how he speaks. Check it against his notebook, and watch how often he has to say **કિલો** after a bare number.
- **Doubtful lines are no longer held for a check** (v0.5.1). An unsure item match goes on the bill as the best guess, so a wrong item is now possible where v0.5.0 would have asked. Watch the eval log's "corrected" share in the first week, and how often he says **એડિટ**.
- "જાર" (jowar) sounds like "ચાર" (four). When Chrome writes "એક કિલો ચાર", the line can't be placed and the app asks which item. Up to 5 speech guesses help here.
- A challan is not a GST invoice. Check with his accountant before printing tax details.
- Prices in `catalog.js` are samples.

## Next, only if he asks for them after 2–3 weeks of use

Monthly customer statements on WhatsApp · Google Sheets export · end-of-day summary · stock in vs flour out.
