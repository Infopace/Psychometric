# Deployment Guide — Decision Making Assessment

Production-ready bundle. Follow each step and verify before moving on.

---

## 0. What's in this bundle

```
decision/
├── index.html              ← main assessment page
├── privacy.html            ← privacy notice linked from consent
├── app.js                  ← frontend (all audit fixes applied)
├── style.css               ← unchanged from your original
├── .htaccess               ← security headers, asset caching
└── api/
    ├── _common.php         ← shared helpers (session, sanitisation, CORS)
    ├── pages.php           ← issues session token + serves scenario pages
    └── save_pdf.php        ← stores uploaded PDFs + audit log
```

The decoy `pdfs/` folder also ships inside `decision/` with a
locked `.htaccess`. Real submissions go OUTSIDE the web root — see step 2.

---

## 1. Upload to your web root

1. SiteGround → **Websites → Site Tools → File Manager**.
2. Navigate to `public_html/`.
3. If you have an existing `decision/` folder, rename it to
   `decision-old` (don't delete yet — that's your rollback).
4. Upload `decision-fixed.zip` to `public_html/` and extract it.

For local XAMPP testing, extract into `C:\xampp\htdocs\` so the path is
`C:\xampp\htdocs\decision\`.

---

## 2. Create the secure storage folder OUTSIDE the web root

This is the critical security fix. PDFs and JSON files contain participants'
full PII — name, phone, email, address, company. They must not live in
`public_html/`.

1. In File Manager, go **up one level** from `public_html/` to `/home/<your-user>/`.
2. Create a folder named `decision-data`.
3. Inside it, create another folder named `pdfs`.
4. Right-click each → Permissions → set to **750**.

Final path: `/home/<your-user>/decision-data/pdfs/`.

For XAMPP local testing: create `C:\xampp\htdocs\decision-data\pdfs\`
(sibling to `decision/`). The PHP will auto-detect it.

---

## 3. Fix the production origin if needed

The PHP files allow requests only from `https://decision.infopaceindia.co.in`.
If your live URL is different (e.g. `www.` prefix), edit `api/_common.php`
around line 33:

```php
$allowedOrigin = getenv('DM_ORIGIN') ?: 'https://decision.infopaceindia.co.in';
```

Replace the fallback with your actual production URL (no trailing slash).
Save.

---

## 4. Set file permissions

All files: **644**. All folders: **755**. File Manager's "change recursively"
option applies this in one click.

---

## 5. Smoke test the API endpoints

Open these URLs in a browser. Replace `your-domain.com` with your actual domain:

| URL | Expected |
|---|---|
| `https://your-domain.com/decision/api/questions.php` | `{"status":"error","message":"Method not allowed"}` |
| `https://your-domain.com/decision/api/
| `https://your-domain.com/decision/api/pages.php` | `{"success":false,"error":"Method not allowed"}` |
| `https://your-domain.com/decision/api/save_pdf.php` | `{"success":false,"error":"Method not allowed"}` |
| `https://your-domain.com/decision/api/_common.php` | **403 Forbidden** |
| `https://your-domain.com/decision/pdfs/` | **403 Forbidden** |
| `https://your-domain.com/decision-data/` | **404 Not Found** |
| `https://your-domain.com/decision-data/pdfs/` | **404 Not Found** |

If any returns something unexpected, check Site Tools → Statistics → Error Log.

---

## 6. End-to-end test

In an **incognito window**, open `https://your-domain.com/decision/`.

1. Fill the form with valid data, click "Proceed to Exercise".
2. On the Introduction screen, click "Begin Exercise".
3. Verify Page 1 (The Situation) loads and the Journey tracker appears.
4. Click through a few pages. On a decision page, confirm the "Go to Page N"
   button stays disabled until you type a reason, then enables.
5. Navigate to the "My Learning" section (reach it via the exercise path, or
   a Y/N page that offers it).
6. Fill all 9 learning textareas — the Submit button should stay disabled
   until all 9 are filled.
7. Click Submit.

Expected:
- PDF downloads to your machine
- Green success banner appears
- "Take exercise again" button is shown

Navigate to `/home/<user>/decision-data/pdfs/` in File Manager:
- New PDF should be there (named `DM_<name>_<timestamp>_<random>.pdf`)
- `submissions.jsonl` should have a new line with the participant's metadata

---

## 7. Verify the resume behaviour

1. Start an assessment, fill the form, answer a few radios. Hit F5.
   - Expected: **resume card appears** above the form.
2. Submit the form completely. After the green banner appears, close the tab,
   open a fresh tab, and type the URL.
   - Expected: **just the participant form. No resume card.**

---

## 8. Set up retention (optional)

Privacy notice promises 12-month retention. Add a cron:

Site Tools → Devs → Cron Jobs → add:
- Schedule: `0 3 1 * *`
- Command: `find /home/<user>/decision-data/pdfs -name 'DM_*.pdf' -mtime +365 -delete`

---

## 9. Listing submissions

```bash
tail -20 /home/<user>/decision-data/pdfs/submissions.jsonl
```

For just names and emails:
```bash
jq -r '[.ts, .name, .email] | @tsv' /home/<user>/decision-data/pdfs/submissions.jsonl
```

---

## Rollback

1. Site Tools → Security → Backups → restore the backup you took before deploying.
2. Site Tools → Speed → Caching → Flush Cache.

---

## Troubleshooting

**Empty page after Start Assessment.** Browser served cached app.js. Hard
refresh (Ctrl+Shift+R), then SiteGround → Speed → Caching → Flush Cache.

**"Storage is not configured correctly" error.** You skipped step 2. Create
`/home/<user>/decision-data/pdfs/` with permissions 750.

**500 error on any API.** Site Tools → Statistics → Error Log. Paste the
error to your developer.

**Validation seems missing.** Open `https://your-domain.com/decision/app.js?v=20260520a`
directly. Line 2 must show `Build: 2026-05-20a`. If it's older, re-upload
app.js + index.html.

---

## What this fix does NOT change

- The visual design, animations, layout, and colour scheme are preserved.
- The PDF still uses native jsPDF + autotable rendering (matches your existing layout exactly).
- The branching navigation, page content, journey tracker, and choice logic are unchanged.
- There is no database — submissions are PDFs + JSONL audit log.
- There is no admin dashboard — view PDFs via File Manager.
