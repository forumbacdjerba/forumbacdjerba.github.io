# Forum Bac Djerba – setup guide

Follow the steps in order. Each step says exactly where to click.
Total time: about 1 hour.

## What's in this folder

| File | What it is |
|---|---|
| `index.html` | 1. Welcome page |
| `section.html` | 2. Choose your section |
| `conferences.html` | 3. Tick up to 3 talks |
| `infos.html` | 4. Personal details |
| `billet.html` | 5. Ticket with QR code |
| `prive.html` | Espace privé: asks for the access code |
| `prof.html` | Teacher space (prof code only) |
| `scanner.html` | QR scanner for the door (prof code or agent code) |
| `css/style.css` | Colours and layout |
| `js/config.js` | **The only file you must edit** (step 4) |
| `js/*.js` | The code of each page |
| `img/logo.png` | The logo. Replace it with the original logo file if you have a better quality one (same name). |
| `supabase/schema.sql` | Creates the database (step 2) |

---

## Step 1 — Install Live Server in VS Code

1. Open VS Code → click the **Extensions** icon on the left (4 squares).
2. Search **Live Server** (by Ritwick Dey) → **Install**.
3. **File → Open Folder…** → choose this `forum-bac` folder.

## Step 2 — Create the database (Supabase)

1. Go to **supabase.com** → **Start your project** → sign in with your GitHub account.
2. **New project**:
   - Name: `forum-bac`
   - Database password: click **Generate**, and save it somewhere safe.
   - Region: **Central EU (Frankfurt)** or **West EU (Paris)** (closest to Tunisia).
   - Click **Create new project** and wait ~2 minutes.
3. On the left menu: **SQL Editor** → **New query**.
4. In VS Code, open `supabase/schema.sql`, select everything (Ctrl+A), copy, and paste it into Supabase.
5. Click **Run**. You should see "Success. No rows returned".

## Step 3 — Create the two access codes

The "Espace privé" page asks only for a **code**. Behind it there are two accounts:

| Code | Opens | Can see |
|---|---|---|
| **Code professeur** | Teacher space + scanner | Everything: talks, students' details, export |
| **Code agent** | Scanner only | Only the name and section of the scanned student. Never the ID number, phone or list. |

Each code is the **password** of its account. Choose codes that are **hard to guess**:
at least **10 characters**, mixing letters, numbers and a symbol, e.g. `Djerba7-Kx4m`.
Not `1234`, not `forum2027`, not a name or a birthday.

1. Left menu: **Authentication** → **Sign In / Providers** (or **Settings**) → turn **off** "Allow new users to sign up" → **Save**.
   (Only the accounts you create yourself can log in.)
2. Still in Authentication, if you find **Password requirements / Minimum password length**, set it to **10**.
3. **Authentication → Users → Add user → Create new user**, twice:
   - **Prof account**: an e-mail (e.g. Mr Jamel's) + the **prof code** as password. Tick **Auto Confirm User**.
   - **Agent account**: another e-mail + the **agent code** as password. Tick **Auto Confirm User**.
     Tip: with Gmail you can add `+agent` before the @, e.g. `yourname+agent@gmail.com`.
4. Give each account its role: **SQL Editor → New query**, paste this (change the two e-mails), then **Run**:

```sql
insert into public.staff (user_id, role, name)
select id, 'prof', 'M. Jamel' from auth.users where email = 'EMAIL-DU-COMPTE-PROF@exemple.com';

insert into public.staff (user_id, role, name)
select id, 'agent', 'Agent entrée' from auth.users where email = 'EMAIL-DU-COMPTE-AGENT@exemple.com';
```

You should see "Success" and **2 rows** in **Table Editor → staff**.

**To change a code** (e.g. a new agent code each year): **Authentication → Users** → click the account → **Reset password** / set a new password.
Give the agent code only to the helpers, on the day of the forum.

## Step 4 — Connect the site to the database

1. In Supabase: **Project Settings** (gear icon) → **API** (or **API Keys**).
2. Copy the **Project URL** and the **anon public** key (it may be called the **publishable** key).
3. In VS Code, open `js/config.js` and paste them between the quotes, plus the **two e-mails** from step 3:

```js
export const SUPABASE_URL = 'https://abcdefgh.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
export const PROF_EMAIL = 'jamel@exemple.com';
export const AGENT_EMAIL = 'yourname+agent@gmail.com';
```

(The e-mails are not secret; the codes are. Never write a code in this file.)

4. Save (Ctrl+S). This key is safe to put in a website: the database rules from step 2 decide what it can do.
   **Never** put the `service_role` / secret key in the website.

## Step 5 — Try it on your computer

1. In VS Code, right-click `index.html` → **Open with Live Server**. The site opens in Chrome.
2. Click **Espace privé** and type the **prof code** → you arrive in the teacher space.
3. Publish 2–3 test talks (tick at least one section on each).
4. Go back to the student site, sign up as a student → you get a ticket with a QR code.
5. Check in the teacher space that the student appears in the table.

6. Click **Se déconnecter**, go to **Espace privé** again and type the **agent code** → you arrive directly on the scanner,
   and you can't open the teacher space.

The scanner also works here if your computer has a webcam: show the QR code on your phone to the webcam.

## Step 6 — Put it online (GitHub Pages, free)

1. On **github.com** → **+** (top right) → **New repository** → name `forum-bac` → **Public** → **Create repository**.
2. Click **uploading an existing file**.
3. Drag **everything inside** the `forum-bac` folder (all files and folders) into the page → **Commit changes**.
4. In the repository: **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main**, folder **/ (root)** → **Save**.
5. Wait 1–2 minutes, refresh: the address appears, like `https://your-name.github.io/forum-bac/`.

To update the site later: open the file on GitHub → pencil icon ✏️ → edit → **Commit changes**,
or upload the changed file again.

## Step 7 — Test with real phones (important!)

- Ask 10–20 friends to sign up from their phones.
- On another phone: **Espace privé** → agent code → choose the talk → **Démarrer la caméra** → scan their tickets.
- Scan the same ticket twice → it must say **Billet déjà utilisé**.
- Type a wrong code a few times → it must say **Code incorrect.** (after many tries Supabase blocks it for a while).
- Try it at school too, where the internet may be slower.
- Then delete the test data (see below) before the real sign-ups open.

---

## How the QR code works

- Each student gets **one** QR code containing a long secret code (32 random characters), with no personal information inside.
- At the door, the scanner selects **which talk** is being checked. A ticket can be used **once per talk**,
  so a student registered for 3 talks can enter each of their 3 talks exactly once.
  A ticket for another talk is refused ("Pas inscrit(e) à cette conférence").
- The check and the "used" mark happen in one step on the server, so two phones can't accept the same ticket twice.

## Delete test data / start a new year

**SQL Editor → New query → Run** (this cannot be undone):

```sql
delete from public.registrations;   -- all students (and their tickets)
delete from public.conferences;     -- all talks
```

Before deleting at the end of the forum, export the list from the teacher space (Exporter).
Students' personal data (ID number, birth date, phone) should not be kept longer than needed.

## Good to know

- The teacher table shows up to 1000 students (Supabase's default limit).
- One registration per CIN. If a student loses their ticket, the teacher can find them in the table.
  Their ticket link can't be shown again yet: that's a possible improvement.
- Not included yet (ideas for later): sending the ticket by e-mail, a printable list per room.
