# Pilot guide: Bolo Challan at the flour mill

This guide is for you, the person running the field test. The owner never needs to read it: the app's **?** button explains everything to him in Gujarati.

**Goal of the pilot (2–3 weeks):** find out whether he bills faster and more accurately by speaking than with his notebook, and what breaks in a real, noisy shop.

---

## 1. Before you go to the shop

- [ ] **Get his real prices.** Ask for today's price of every item he sells, and whether he sells anything not in the list. The app ships with SAMPLE prices, and the setup screen makes him confirm them.
- [ ] **Deploy once** (section 6) and keep that URL **forever**. The data is stored per web address. A new URL means an empty app, and moving the data across means a backup and restore.
- [ ] Have his **UPI ID** (for example `name@okaxis`) if he wants the QR code on challans. This is optional.
- [ ] Your own WhatsApp should be ready to receive his backups, problem reports and PIN recovery code.
- [ ] **Google Drive backup:** do the one-time setup in section 7 and push the client ID *before* the visit. Add his Gmail address as a test user. Without a client ID, the Drive option simply doesn't appear.

## 2. First visit (about 30 minutes)

1. On **his** Android phone, open the URL in **Chrome** (not the WhatsApp in-app browser). Choose **⋮ → Install app** (or *Add to Home screen*).
2. Open the app **from the home-screen icon**. Installed apps get stronger storage protection than a browser tab.
3. **Setup screen:** enter the shop name and phone, then the UPI ID. Fix every price and switch off items he doesn't sell. Tap **બધું બરાબર, શરૂ કરો**.
4. Tap the mic once and allow microphone access.
5. **Bill 5 real orders together**, out loud, with the chakki running. Watch where he hesitates. Don't explain the yellow "check" lines unless he gets stuck: the point is to see whether the screen explains itself.
6. **PIN:** go to **Settings → PIN લૉક → PIN રાખો** and let **him** choose and type the 4 digits. The app then shows an 8-digit **recovery code once**. Have him tap **કોડ મોકલો** and send it to you on WhatsApp, and write it in his notebook too. That code is the only way back in if he forgets the PIN.
7. **Google Drive:** **Settings → Google Drive બેકઅપ → Google એકાઉન્ટ જોડો**, using **his** Google account. The first backup runs straight away. Check the card says "જોડાયેલું: his email".
8. Also press **બેકઅપ મોકલો** once and send the file to your WhatsApp: a second copy that doesn't depend on Google.
9. Check **Settings → ડેટા**: the shield line should be green ("the phone won't clear this data on its own"). If it's yellow, make sure the app was opened from the home-screen icon, then check again the next day. Chrome grants this protection to apps that are installed and used.

## 3. The habits that protect his data

| Habit | Why | How |
|---|---|---|
| **One-tap Google backup every day** | Every bill lives on his phone. A lost phone, a factory reset or "Clear data" in Chrome deletes it. Drive keeps the last 30 days. | With Google connected, a yellow banner appears when the last backup is about a day old. He taps **Google માં બેકઅપ** once. While that sign-in lasts (one hour), each new bill is also uploaded quietly. |
| **A WhatsApp backup file now and then** | A copy that doesn't depend on Google, and the only kind you can open yourself. | **Settings → બેકઅપ મોકલો**. Without Google connected, the banner asks for this every 3 days. **Keep every file he sends you.** |
| **Never "Clear data" for Chrome, and never uninstall** | That deletes the app's storage. | Tell him plainly. If the phone has to be reset, restore it from the latest backup: **Settings → ડેટા → બેકઅપ પાછું લાવો**. |

Restoring always downloads a safety copy of the current data first (when the phone has bills), and a file that isn't a valid backup is refused.

**New or reset phone:** install the app, then tap **"પહેલાં આ એપ વાપરી છે? Google Drive માંથી હિસાબ પાછો લાવો"** on the setup screen and sign in with his Google account. The app offers the backup with the most bills. A phone with fewer bills than Drive **never** uploads over it: it offers to restore instead. His PIN comes back with the data.

**PIN forgotten:** on the lock screen, **PIN ભૂલી ગયા?** → the 8-digit recovery code → he sets a new PIN. Recovery is deliberately *not* "sign in with Google". Chrome on his phone is already signed in to his account, so anyone holding the phone would get straight through. After 5 wrong tries, each further try waits 30 seconds.

**PIN and recovery code both lost:** the data is still in his backups, but the PIN travels with them. Take his latest WhatsApp backup file, open it in a text editor, and replace the values of `pinHash`, `pinSalt`, `recHash` and `recSalt` with `null`. On his phone, open Chrome → ⋮ → Settings → Site settings → All sites → your Pages site → **Delete data**. Then open the app, finish setup, and restore that edited file through **Settings → ડેટા → બેકઅપ પાછું લાવો**. Bills made after that file was sent are lost, which is another reason to send the recovery code to yourself on day one.

## 4. Weekly check-in (10 minutes, a call is fine)

Ask him to tap **? → સમસ્યા જણાવો → ફાઇલ મોકલો**, even if nothing is wrong. The file contains:

- the app version, phone model, storage status and any errors;
- the last 60 spoken or typed lines, each with **what the speech engine heard (all 3 guesses), what the parser chose, and what he saved**. This is your eval set;
- the words the app has learned from his corrections, and the current prices.

It has no bill amounts or customer list. A spoken line may include a customer's name if he said one, so keep these files private.

Then open **Report** on his phone (or have him send a screenshot):

| Metric (Report screen) | What good looks like | If not |
|---|---|---|
| **Time per bill** (median) | Falling week over week, and below his notebook time | Watch him bill: is it the mic, the review prompts or the sharing? |
| **How lines were added**: voice / typed / tapped | Voice staying high after week 1 | If voice drops, ask why: noise, accuracy, or embarrassment in front of customers? |
| **Voice accuracy**: right with no edits | Over 80% by week 2 | Read the problem-report lines: is it the speech engine (the guesses are wrong) or the parser (the guesses are right but the parse is wrong)? |
| **Top corrections** | Shrinking | Each one is a word to add as an alias, or a parser rule to fix |
| Does he still keep the paper notebook? | Ask him | Ask him what the notebook does that the app doesn't |

**Questions worth asking:** Which part is slower than paper? Did a customer ever question a challan amount? Would he pay for this, and how much? What does he want next? Typical answers: credit ledger (ઉધાર), daily summary on WhatsApp, stock.

## 5. Known risks for this pilot

- **Voice needs internet and Chrome.** Typing and tapping work offline, and the whole app opens with no signal.
- **Noise.** The chakki is loud. If accuracy is poor, try a cheap wired earphone mic before blaming the parser.
- **Speech engine variation.** Chrome may write numbers as digits ("250") or as words ("અઢીસો"). The parser handles both, but watch the problem reports.
- **"Grams or kilos?"** A bare number from 50 to 99 ("પચાસ ઘઉં"), any grinding (દળામણ) quantity with no unit, or a typed quantity over 50 kg asks him to choose with one tap. If he finds this annoying, note when it happens.
- **Words the app learns from his corrections** are listed under each item in **Settings → items**. A wrong one can be deleted there, and the toast offers **Undo** right after learning.
- A challan is **not a GST invoice**. Check with his accountant before he relies on it for tax.

## 6. Deploying and updating (₹0)

**First time:** create a GitHub repository, push this folder, then go to **Settings → Pages → Source: GitHub Actions**. The workflow in `.github/workflows/pages.yml` runs the tests, builds `dist/` and publishes it. Your URL will be `https://<user>.github.io/<repo>/`.

**Every update:**

```powershell
npm test
```

```powershell
npm run build
```

Then commit and push. The workflow deploys only if the tests pass. His phone downloads the new version in the background on the next launch and uses it from the launch after that. This keeps all files from the same version, so a half-updated app never fails to start. Bump `APP_VERSION` in `js/config.js` for anything he should notice. The version appears at the bottom of Settings and in every problem report.

**To roll back:** revert the commit and push.

**Hidden tools:** tap the version line at the bottom of Settings 5 times to show demo data, the eval-log export and *erase everything*. Erasing also downloads a safety copy first. Demo bills are numbered from 900001 and never touch his real challan numbers.

## 7. Google Drive backup setup (one time, about 10 minutes, ₹0)

Do this with **your** Google account. It creates the app's sign-in identity, an OAuth client ID. It gives you **no access** to his Drive or his data: the app stores backups in a hidden app folder in his Drive that only this app can read.

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project named **Bolo Challan**.
2. **APIs & Services → Library**: search for **Google Drive API** and click **Enable**.
3. **Google Auth Platform** (older consoles call it **OAuth consent screen**) → **Get started**:
   - App name **Bolo Challan**, and your email as the support email.
   - Audience: **External**.
   - Contact email: yours. Accept the policy and create.
4. **Audience → Test users → Add users**: add **his Gmail address** (and yours, for testing). Leave the publishing status as **Testing**. Only listed test users can sign in, up to 100.
5. **Data access → Add or remove scopes**: add `https://www.googleapis.com/auth/drive.appdata` and `https://www.googleapis.com/auth/userinfo.email`, then save.
6. **Clients → Create client**:
   - Application type: **Web application**, name **Bolo Challan web**.
   - **Authorized JavaScript origins:** add `https://jhanmodi.github.io` (origin only, no `/bolo-challan` path). Add `http://localhost:5173` too, to test on your computer.
   - Leave redirect URIs empty, and click **Create**.
7. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `js/config.js`:

   ```js
   export const GOOGLE_CLIENT_ID = 'xxxxxxxx.apps.googleusercontent.com';
   ```

   A client ID is not a secret, so it's safe to commit. Run `npm test`, commit and push. The Drive card appears in Settings after the update arrives on the phone, which is on the second launch.

**What he'll see:** on the first connection, a Google account chooser and a consent screen. While the app is in Testing, Google may also show **"Google hasn't verified this app"**; he taps **Continue**. If you ever move beyond a test-user list, Google may require the app to be verified.

**Why backups need a tap:** a website with no server can get a Google access token only from a tap, and only for one hour. A fully automatic backup would need a server (and money). One tap a day, plus quiet uploads after each bill during that hour, is the ₹0 version.
