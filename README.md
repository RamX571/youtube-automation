# YouTube Daily Automation (Private Repo)

Roz **1 video/Short** automatically upload karne ke liye **100% Free** & **Private** GitHub Actions + YouTube Data API v3 setup.

- **Private Repository**: Code, prompts, metadata, aur Actions logs sirf aap (admin) dekh sakte hain.
- **GitHub Actions Free Tier**: Private repo par **2,000 Linux minutes/month** free milte hain. Roz 1 upload mein lagbhag **30–60 minutes/month** lagte hain (~2–3% quota).
- **Daily Safety Cap**: `daily_limit: 1` (Asia/Kolkata timezone) + `state/uploaded.json` duplicate protection (SHA-256 hash & file ID), taaki kabhi ek din mein 2 video ya duplicate upload na ho.
- **YouTube Free Quota**: `videos.insert` ke liye default **100 uploads/day** free bucket (June 2026 se alag quota) aur unverified projects se bhi **`public` / `unlisted`** upload allowed hai (Nov 2026 update).

---

## Folder Structure

```text
.github/workflows/daily-upload.yml   # Roz 10:00 AM IST (04:30 UTC) auto-run + manual trigger
config/settings.json                 # Timezone, daily_limit=1, default privacy/category/tags
queue/pending/                       # Optional local video queue (agar Drive use na karein)
queue/sample_metadata.example.json   # Sidecar JSON example (title, description, tags, thumbnail)
scripts/get_refresh_token.py         # One-time local OAuth helper
scripts/check_setup.py               # Credentials + channel + queue test script
src/                                 # Uploader, Drive/local source, metadata, state tracker
state/uploaded.json                  # Uploaded videos log (duplicate rokne ke liye)
```

---

## One-Time Setup (Sirf Ek Baar)

### Step 1: Google Cloud Project & APIs Enable Karein
1. [Google Cloud Console](https://console.cloud.google.com/) mein ek naya project banayein (e.g., `youtube-automation`).
2. **APIs & Services → Library** mein jaakar enable karein:
   - **YouTube Data API v3** (zaroori)
   - **Google Drive API** (recommended, agar videos Drive folder se lena chahte hain)

### Step 2: OAuth Consent Screen Setup (7-Day Expiry Se Bachein!)
1. **APIs & Services → OAuth consent screen** (ya Google Auth Platform → Branding/Audience) kholein.
2. User Type: **External** choose karein, App Name & email fill karein.
3. **Publishing status ko `"In production"` par publish karein!**
   - *Zaroori*: Agar app **"Testing"** mode mein rahega to `refresh_token` **har 7 din mein expire** ho jaayega.
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   - Application type: **Desktop app**
   - JSON file download karein (is file ko git repo mein **kabhi commit mat karein**).

### Step 3: One-Time `YT_REFRESH_TOKEN` Nikalein
Apne PC/device par repo clone karke ek baar chalayein:

```bash
pip install -r requirements.txt
python3 scripts/get_refresh_token.py --client-secrets path/to/client_secret.json
```

*(Agar Google Drive nahi chahiye, to `--drive none` pass karein. Agar Drive se files sirf padhni hain aur move nahi karni, to `--drive ro` pass karein.)*

Browser khulega → apne YouTube channel wale Google Account se allow karein → terminal par 3 values milengi:
- `YT_CLIENT_ID`
- `YT_CLIENT_SECRET`
- `YT_REFRESH_TOKEN`

### Step 4: GitHub Secrets Add Karein
Is repo mein jaayein: **Settings → Secrets and variables → Actions → New repository secret**

| Secret Name | Zaroori? | Value |
| :--- | :---: | :--- |
| `YT_CLIENT_ID` | Haan | Step 3 se |
| `YT_CLIENT_SECRET` | Haan | Step 3 se |
| `YT_REFRESH_TOKEN` | Haan | Step 3 se |
| `GDRIVE_FOLDER_ID` | Recommended | Drive `Pending` folder URL ke aakhri part wala ID |
| `GDRIVE_POSTED_FOLDER_ID` | Optional | Upload hone ke baad video jis Drive `Posted` folder mein move ho |

**Optional Repository Variables** (**Settings → Secrets and variables → Actions → Variables**):
- `YT_PRIVACY_STATUS`: default `private` hai (safe testing ke liye). Test pass hone ke baad ise `public` (ya `unlisted`) set karein!
- `YT_CATEGORY_ID`: default `22` (People & Blogs). e.g., `28` (Science & Tech), `27` (Education), `24` (Entertainment).
- `DAILY_LIMIT`: default `1`.
- `TIMEZONE`: default `Asia/Kolkata`.
- `SOURCE_MODE`: default `auto` (`GDRIVE_FOLDER_ID` set ho to `drive`, warna `local`).

---

## Daily Use Kaise Karein

### Option A: Google Drive Queue (Best — Zero Git Bloat)
1. Apne Google Drive `Pending` folder mein video upload karein (e.g., `01_mera_short.mp4`).
2. *(Optional)* Same naam ki metadata file aur thumbnail daalein:
   - `01_mera_short.json` (`queue/sample_metadata.example.json` dekhein)
   - `01_mera_short.jpg` ya `01_mera_short.png`
3. Roz **10:00 AM IST** (`04:30 UTC`) par GitHub Actions sabse purani **1 video** pick karke upload kar dega aur `Posted` folder mein move kar dega.

### Option B: Local Repo Queue (Bina Drive ke)
1. Chhoti videos (GitHub 100 MB limit ke andar) `queue/pending/` mein commit karein.
2. Upload hone ke baad workflow use `queue/pending/` se hata kar `state/uploaded.json` update kar dega.

### Option C: Manual Trigger / Test (`Actions` tab)
**Actions → Daily YouTube Upload → Run workflow** par jaakar aap:
- `upscale_4k: true` (default) se Drive video ko FFmpeg se 4K upscale karke old file ko Trash mein daal kar same naam par 4K video save karega aur wahi 4K video YouTube par upload karega.
- `publish_at` mein ISO 8601 timezone timestamp (e.g., `2026-12-28T10:00:00+05:30`) dekar video YouTube par schedule kar sakte hain.
- `dry_run: true` se bina Drive modify ya YouTube upload kiye plan validate kar sakte hain.
- `source: url` aur `video_url` dekar kisi direct link se 1 video upload kar sakte hain.

### Option D: `start` Trigger (Project Mode)
Is repo ko project ke roop mein select karke **`start`** (ya **`स्टार्ट`**) likhne par `AGENTS.md` / `GEMINI.md` instructions ke mutabiq automatic workflow trigger hota hai:
1. Google Drive pending folder se video uthata hai
2. FFmpeg se aspect-ratio preserve karte hue 4K (`3840×2160` landscape, `2160×3840` Shorts/vertical, ya `2160×2160` square) upscale karta hai (pehle se 4K ho to skip)
3. Naya 4K video **same filename** se Drive folder mein resumable upload karke verify karta hai
4. Old low-quality video ko safely Drive Trash mein bhej deta hai (30-day recovery safety net)
5. Wahi 4K video YouTube par schedule (`publishAt`) / upload karta hai

Optional Repository Variables: `UPSCALE_4K` (`true`/`false`), `UPSCALE_PRESET` (`faster`/`medium`), `UPSCALE_CRF` (`18`), `DRIVE_REPLACE_ORIGINAL` (`true`/`false`).

---

## Shorts & AI Content Rules
- **YouTube Shorts**: Alag API nahi hai — `9:16` (1080×1920) ya `1:1` video jo **3 minute ya usse kam** ho, automatically Short ban jaati hai.
- **Custom Thumbnail on Shorts**: Sidecar JSON mein `"waitForProcessingForThumbnail": true` rakhein taaki processing complete hone ke baad thumbnail set ho.
- **AI Disclosure**: Realistic AI/synthetic video ke liye JSON mein `"containsSyntheticMedia": true` set karein.
- **Schedule Time Badalna**: `.github/workflows/daily-upload.yml` mein `cron: "30 4 * * *"` UTC time mein hai (IST = UTC + 5:30). Jaise shaam **7:00 PM IST** ke liye `"30 13 * * *"`.

---

## Comment Auto-Reply Bot (Gemini API, Every 5 Min)

`.github/workflows/comment-auto-reply.yml` har **5 minute** (GitHub Actions ka minimum cron) mein naye comments check karta hai aur **Gemini API** (`gemini-3.5-flash-lite`) se friendly, human-tone reply deta hai:
- **Exact language match**: English → English, Hinglish → Hinglish (Roman script), Hindi → Hindi (Devanagari).
- **Spam & duplicate safety**: Links/promos, apne channel ke comments, pehle se replied threads, aur 48 ghante se purane comments skip karta hai.
- **Privacy**: Public repo ke `state/replied_comments.json` mein sirf comment ID, video ID, status, language, aur timestamp save hota hai (koi name ya comment text nahi).

**One-time setup (comment reply chalu karne ke liye):**
1. Google AI Studio se ek `GEMINI_API_KEY` banayein aur **Settings → Secrets and variables → Actions** mein `GEMINI_API_KEY` secret add karein.
2. Apne active channel ka refresh token **`youtube.force-ssl`** scope ke saath dubara generate karein (reply post karne ke liye zaroori):
   ```bash
   python3 scripts/get_refresh_token.py --client-secrets path/to/client_secret.json --comments
   ```
   aur repo secret (`YT_REFRESH_TOKEN` ya `YT_REFRESH_TOKEN_2`) update karein.
3. Optional test: **Actions → YouTube Comment Auto-Reply → Run workflow** (`dry_run: true`).

---

## Local Tests & Verification

```bash
# Offline unit tests
python3 -m unittest discover -s tests -v

# Live credential check (env vars / secrets set hone ke baad)
python3 scripts/check_setup.py
```

---

## Troubleshooting
- **Token 7 din baad expire ho gaya (`invalid_grant`)**: Google Cloud OAuth Consent Screen ko **"In production"** publish karke `scripts/get_refresh_token.py` dubara chalayein aur `YT_REFRESH_TOKEN` Secret update karein.
- **Video upload hui par thumbnail fail**: Channel ko custom thumbnails ke liye YouTube Studio mein verify karna hota hai (video state phir bhi save hoti hai taaki duplicate upload na ho).
- **`uploadLimitExceeded`**: Yeh Google Cloud quota nahi, YouTube channel ki per-channel daily limit hai. Kuch ghante baad try karein.
