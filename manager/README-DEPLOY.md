# Deployment Guide — Managerial Response Exercise Assessment

Production-ready bundle. Follow each step and verify before moving on.

---

## 0. What's in this bundle

```
managerial/
├── index.html              ← main assessment page
├── privacy.html            ← privacy notice linked from consent
├── app.js                  ← frontend (all audit fixes applied)
├── style.css               ← unchanged from your original
├── .htaccess               ← security headers, asset caching
└── api/
    ├── _common.php         ← shared helpers (session, sanitisation, CORS)
    ├── questions.php       ← issues session token + serves the 64 pairs
    ├── score.php           ← server-side scoring (CF table never reaches browser)
    └── save_pdf.php        ← stores uploaded PDFs + audit log
```

The decoy `pdfs/` folder also ships inside `managerial/` with a
locked `.htaccess`. Real submissions go OUTSIDE the web root — see step 2.

---

## 1. Upload to your web root

1. SiteGround → **Websites → Site Tools → File Manager**.
2. Navigate to `public_html/`.
3. If you have an existing `managerial/` folder, rename it to
   `managerial-old` (don't delete yet — that's your rollback).
4. Upload `managerial-fixed.zip` to `public_html/` and extract it.

For local XAMPP testing, extract into `C:\xampp\htdocs\` so the path is
`C:\xampp\htdocs\managerial\`.

---

## 2. Create the secure storage folder OUTSIDE the web root

This is the critical security fix. PDFs and JSON files contain participants'
full PII — name, phone, email, address, company. They must not live in
`public_html/`.

1. In File Manager, go **up one level** from `public_html/` to `/home/<your-user>/`.
2. Create a folder named `managerial-data`.
3. Inside it, create another folder named `pdfs`.
4. Right-click each → Permissions → set to **750**.

Final path: `/home/<your-user>/managerial-data/pdfs/`.

For XAMPP local testing: create `C:\xampp\htdocs\managerial-data\pdfs\`
(sibling to `managerial/`). The PHP will auto-detect it.

---

## 3. Fix the production origin if needed

The PHP files allow requests only from `https://managerial.infopaceindia.co.in`.
If your live URL is different (e.g. `www.` prefix), edit `api/_common.php`
around line 33:

```php
$allowedOrigin = getenv('MRE_ORIGIN') ?: 'https://managerial.infopaceindia.co.in';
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
| `https://your-domain.com/managerial/api/questions.php` | `{"success":false,"error":"Method not allowed"}` |
| `https://your-domain.com/managerial/api/score.php` | `{"success":false,"error":"Method not allowed"}` |
| `https://your-domain.com/managerial/api/save_pdf.php` | `{"success":false,"error":"Method not allowed"}` |
| `https://your-domain.com/managerial/api/_common.php` | **403 Forbidden** |
| `https://your-domain.com/managerial/pdfs/` | **403 Forbidden** |
| `https://your-domain.com/managerial-data/` | **404 Not Found** |
| `https://your-domain.com/managerial-data/pdfs/` | **404 Not Found** |

If any returns something unexpected, check Site Tools → Statistics → Error Log.

---

## 6. End-to-end test

In an **incognito window**, open `https://your-domain.com/managerial/`.

1. Fill the form with valid data, click Start Assessment.
2. Verify the assessment page loads with the 64 question pairs.
3. Answer all 64 pairs (or test partial completion — the Submit button
   should stay disabled until all 64 are answered AND all 9 textareas are filled).
4. Fill the 9 textareas.
5. Click Submit.

Expected:
- PDF downloads to your machine
- Green success banner appears
- "Take assessment again" button is shown

Navigate to `/home/<user>/managerial-data/pdfs/` in File Manager:
- New PDF should be there (named `MRE_<name>_<timestamp>_<random>.pdf`)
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
- Command: `find /home/<user>/managerial-data/pdfs -name 'MRE_*.pdf' -mtime +365 -delete`

---

## 9. Listing submissions

```bash
tail -20 /home/<user>/managerial-data/pdfs/submissions.jsonl
```

For just names and emails:
```bash
jq -r '[.ts, .name, .email] | @tsv' /home/<user>/managerial-data/pdfs/submissions.jsonl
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
`/home/<user>/managerial-data/pdfs/` with permissions 750.

**500 error on any API.** Site Tools → Statistics → Error Log. Paste the
error to your developer.

**Validation seems missing.** Open `https://your-domain.com/managerial/app.js?v=20260520a`
directly. Line 2 must show `Build: 2026-05-20a`. If it's older, re-upload
app.js + index.html.

---

## What this fix does NOT change

- The visual design, animations, layout, and colour scheme are preserved.
- The PDF still uses html2canvas rendering (matches your existing styling exactly).
- The scoring logic, the 64 pairs, the correction-factor table, and the response grid are unchanged.
- There is no database — submissions are PDFs + JSONL audit log.
- There is no admin dashboard — view PDFs via File Manager.
