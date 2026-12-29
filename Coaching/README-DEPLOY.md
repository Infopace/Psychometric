# Deployment Guide — Coaching: Telling vs Coaching

This is the production-ready bundle. Below is what to do on SiteGround
(or any standard Apache + PHP host), in order, with what to verify after
each step.

---

## 0. What's in this bundle

```
coaching/
├── index.html              ← main assessment page
├── privacy.html            ← privacy notice linked from consent
├── app.js                  ← frontend (all audit fixes applied)
├── style.css               ← unchanged from your original
├── .htaccess               ← security headers, asset caching, protect _includes
└── api/
    ├── _common.php         ← shared helpers (session, sanitisation, CORS)
    ├── config.php          ← issues session token + serves board positions
    ├── score.php           ← validates + computes phase times
    └── save_pdf.php        ← stores uploaded PDFs + audit log
```

No `pdfs/` folder inside `coaching/`. Storage lives in a separate folder
**outside** the web root — see step 2.

---

## 1. Upload `coaching/` to your web root

1. Log in to SiteGround → **Websites → Site Tools → File Manager**.
2. Navigate to `public_html/`.
3. **Back up the existing `coaching/` folder if you have one** — right-click,
   Compress, download the zip. Keep it in case you need to roll back.
4. If you have an existing `coaching/` folder, **rename** it (e.g.
   `coaching-old`) rather than deleting — you can delete it once the new
   version is verified working.
5. Upload your `coaching-fixed.zip` and extract it into `public_html/`.
   You should now have `public_html/coaching/` with the files listed above.

---

## 2. Create the secure storage folder OUTSIDE the web root

This is the critical security step. PDFs contain participants' full PII
(name, phone, email, address, all answers). They must not sit in `public_html/`,
because anything in `public_html/` can in principle be served over HTTP.

1. In File Manager, navigate **up one level** from `public_html/`. You should
   see folders like `logs/`, `mail/`, `tmp/`, and `public_html/`. You're now
   at `/home/<your-cpanel-user>/`.
2. Create a new folder here named `coaching-data`.
3. Inside `coaching-data/`, create another folder named `pdfs`.
4. Right-click on each — `coaching-data` and `coaching-data/pdfs` — and set
   **Permissions** to **750** (Owner: read+write+execute, Group: read+execute,
   World: nothing).

Your full path should be: `/home/<your-cpanel-user>/coaching-data/pdfs/`.

This folder is invisible to the public internet because the web server's
document root is `public_html/`, not `/home/<user>/`. There is no URL that
can reach it.

**For local XAMPP testing:** the equivalent path is
`C:\xampp\htdocs\coaching-data\pdfs\` (one level above your `coaching/` folder).
Create those folders manually; the PHP will use them automatically.

---

## 3. Verify the production origin

The PHP files are hardcoded to allow requests only from
`https://coaching.infopaceindia.co.in`. If your live URL is different (e.g.
`www.` prefix or a different domain), you need to update one line.

1. In File Manager, open `public_html/coaching/api/_common.php`.
2. Around line 33, find:
   ```php
   $allowedOrigin = getenv('COACH_ORIGIN') ?: 'https://coaching.infopaceindia.co.in';
   ```
3. Replace the fallback string with your actual production URL (no trailing
   slash).
4. Save.

---

## 4. Set file permissions

In `public_html/coaching/`:
- All `.php`, `.js`, `.html`, `.css`, `.md` files → **644**
- The `api/` folder → **755**
- The root `.htaccess` → **644**

File Manager has a "change permissions recursively" option you can use to
apply 644/755 across the whole `coaching/` tree at once.

---

## 5. Smoke test — verify PHP is running

Open these URLs in your browser. Replace `your-domain.com` with your actual
domain:

| URL | Expected |
|---|---|
| `https://your-domain.com/coaching/api/config.php` | `{"error":"Method not allowed"}` |
| `https://your-domain.com/coaching/api/score.php` | `{"error":"Method not allowed"}` |
| `https://your-domain.com/coaching/api/save_pdf.php` | `{"error":"Method not allowed"}` |
| `https://your-domain.com/coaching/api/_common.php` | **403 Forbidden** |
| `https://your-domain.com/coaching-data/` | **404 Not Found** |
| `https://your-domain.com/coaching-data/pdfs/` | **404 Not Found** |

The "Method not allowed" responses prove PHP is parsing and running. The
403 on `_common.php` proves the include-file protection in `.htaccess` is
working. The 404 on `coaching-data/` proves PDFs sit safely outside the
web root.

If any returns something unexpected — a white page, raw PHP code,
a directory listing — stop and check Site Tools → **Statistics → Error Log**.

---

## 6. End-to-end test — complete one assessment

Open the assessment in an **incognito window** (so no leftover localStorage):
`https://your-domain.com/coaching/`

1. Fill the participant form with valid data.
2. Click Proceed. Phase 1 board should appear with the timer counting down.
3. Click numbers 1–60 (or use the manual "Phase 2 →" / "Case Studies →"
   skip buttons for speed during testing).
4. Complete Phase 2 the same way.
5. Fill all 5 case studies (pick Coach / Counsel / Both for each, type a
   justification).
6. Fill all 9 "My Learning" textareas.
7. Click Submit.

Expected:
- PDF downloads to your machine
- Green success banner appears: "Submission complete..."
- The banner shows the exact server path where the file was saved
- A "Take assessment again" button is offered

Navigate to that exact server path in File Manager. You should see:
- The new PDF file (named `COACH_<name>_<timestamp>_<random>.pdf`)
- A `submissions.jsonl` file containing one JSON line per submission

---

## 7. Verify the resume behaviour

Resume should appear only when the user accidentally reloads or uses
back/forward. It should NOT appear on a fresh URL visit.

1. Start an assessment, get to Phase 1, hit F5.
   - Expected: resume card appears with "Resume →" and "Start fresh" buttons.
2. After clicking Submit and seeing the green banner, close the tab. Open
   a new tab and type the URL.
   - Expected: empty participant form. No resume card.

---

## 8. Set up retention (optional but recommended)

The privacy notice promises 12-month retention. Without a cron, PDFs
accumulate forever.

Site Tools → **Devs → Cron Jobs** → add:
- Schedule: `0 3 1 * *` (3 AM on the 1st of every month)
- Command (replace `<user>`):
  ```
  find /home/<user>/coaching-data/pdfs -name 'COACH_*.pdf' -mtime +365 -delete
  ```

---

## 9. Listing submissions

Since there's no database, the audit trail is `submissions.jsonl` in the
PDFs folder. To see who submitted recently:

```bash
tail -20 /home/<user>/coaching-data/pdfs/submissions.jsonl
```

To extract just names and emails:
```bash
jq -r '[.ts, .name, .email] | @tsv' /home/<user>/coaching-data/pdfs/submissions.jsonl
```

---

## Rollback

If something breaks and you need to revert quickly:

1. Site Tools → Security → Backups → restore the backup you took before deploying.
2. Site Tools → Speed → Caching → Flush Cache.
3. The site is back to the previous version in ~5 minutes.

---

## If something doesn't work

**Symptom: empty page after Proceed.**
Browser served a cached `app.js`. Hard refresh with Ctrl+Shift+R, then
Site Tools → Speed → Caching → Flush Cache.

**Symptom: submit fails with "Storage directory does not exist".**
You skipped step 2. Create `/home/<user>/coaching-data/pdfs/` with
permissions 750.

**Symptom: submit fails with "Storage directory exists but is not writable".**
Permissions wrong. Right-click the folder → Permissions → 750.

**Symptom: 500 error on any API call.**
Site Tools → Statistics → Error Log → check the most recent entries.
Paste the error to your developer.

**Symptom: validation seems missing.**
Open `https://your-domain.com/coaching/app.js?v=20260511j` directly. Line 2
must show `Build: 2026-05-11j`. If it shows an older build, the new file
isn't deployed — re-upload `app.js` and `index.html`.

---

## What this fix does NOT change

These are intentional design decisions:

- **Number positions are still identical for every session.** Randomising
  changes the test methodology. Your call to make.
- **There is no database.** Submissions are PDFs + JSONL audit log.
- **No admin dashboard.** Operators view PDFs via File Manager.
