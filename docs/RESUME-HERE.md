# RESUME HERE — Bhakthi Bookshelf: Google Play app + BillDesk (state as of 2026-12-14)

Project folder: /home/lakshmikanths/hindu-website/hindu-religious-books_module4_new (Next.js, prod = bhakthibookshelf.in)
Prod server: Lightsail 43.204.253.174 — `ssh -i ~/mykey.pem ubuntu@43.204.253.174` (app on port 3010, pm2 "bhakthi-app").
Full history: ~/.claude/projects/-home-lakshmikanths-hindu-website-hindu-religious-books-module4-new/memory/play-billing.md (read its END).

## Where we are
1. **Google Play production review: IN PROGRESS.** Submitted 2026-12-08; owner screenshot 2026-12-09 12:45 shows
   Publishing overview = "Changes in review" (11 (1.9) full rollout, India, en-IN listing). Managed publishing OFF →
   app goes live automatically when approved. Public link (404 until live):
   https://play.google.com/store/apps/details?id=com.bhakthibookshelf.app
2. **BillDesk application 2611242627** (Google uses BillDesk to verify the payments profile; needed before real Play sales).
   Latest (4th) email, 2026-12-09: ONLY problem = "mobile application not live". Authority letter, partner list,
   senior management list = accepted.
3. **Play in-app products:** all 201 created on 2026-12-09 (200 books `book_<id>` ₹29 + `plan_1` Lifetime ₹999) as
   **DRAFT, not activated**. The app hides prices/Buy until products are ACTIVE (code deployed, commit b28b73a).

## Update 2026-12-14
- Play review STILL IN PROGRESS (Publishing overview = "Changes in review"). **Managed publishing turned OFF** today (it had been ON) → app goes live automatically on approval. Play link still 404.
- Dashboard steps for closed/open testing + pre-registration are optional — ignore.
- Owner enrolled in the **15% service fee** (account group); verify later: Home → Settings → Developer account (Enrolled/Active) or Google email.
- Website: Search Console "Soft 404" fixed + deployed (`14cb95e`), validation started 14/12/2026.
- If no Google approval by ~22 Dec → check Play Console notifications + Policy status, then contact Play support.

## Update 2026-12-15 - APP IS LIVE ON GOOGLE PLAY
- Play Console notification 15 Dec: "App update published". Public link verified from the server = 200:
  https://play.google.com/store/apps/details?id=com.bhakthibookshelf.app
- Step 1 below is DONE. NEXT = step 2: owner resubmits BillDesk with this URL. Products still DRAFT until BillDesk approves.
- BillDesk resubmit page (connect.billdesk.com/reSubmit) opens directly at "Please upload Partnership Registration Certificate"; it does NOT
  ask "registered? yes/no", and the dropdown has ONLY the partnership certificate option (max 2 MB). Firm has no such certificate, so do not
  upload the deed there. Advised owner: email onboarding@billdesk.com (app live + unregistered firm + deed + GST attached), wait for reply.
  Deed copy under 2 MB: ~/BillDesk-Upload-2611242627/Partnership-Deed-under-2MB.pdf

## Update 2026-12-16 - FRESH BILLDESK APPLICATION (replaces step 2 below)
- Owner asked BillDesk to REJECT application 2611242627 and will start a new one, answering "Is your partnership registered?" = **NO**
  (question is on the Business PAN page; after that page it cannot be assumed editable). Rejection not yet confirmed by BillDesk as of writing.
- Do NOT use the old "Resume" link (opens the old application). Start from the Google email "Verification required with BillDesk to receive
  payments on Google Play", or the verification prompt on the Play Console payments profile.
- Papers: ~/BillDesk-Fresh-Application/ (Letters-PRINT-AND-SIGN = 3 letters, no application ID, date blank, for INK signatures + seal;
  Partnership-Deed.pdf; GST-Certificate.pdf; Udyam-Certificate.pdf). Old self-made partnership certificate deliberately left out.
- 2026-12-16 evening: BillDesk PHONED: wants a letterhead declaration that the firm has no partnership registration, only the deed, with seal +
  Vishwa's sign. Made (ID 2611242627): Declaration-SIGNED.pdf, Declaration-SIGNED-with-Deed.pdf, Declaration-PRINT-AND-INK-SIGN.pdf,
  Declaration-editable.docx in ~/BillDesk-Fresh-Application/. Vishwa must approve before sending. Old application may therefore continue
  (fresh one only if BillDesk says so).
- 2026-12-16: owner says the declaration email to BillDesk is SENT. WAITING for reply; if none by ~2026-12-21, owner calls/reminds.
  Do not start a new application unless BillDesk asks for one.
- 2026-12-16: 16 missing products created → Play has 217 products (216 books + plan_1), ALL DRAFT.
- 2026-12-16: **Admin → Play auto-sync DEPLOYED** `c1bec7f`, prod smoke 77/77, live status = 216 books, 0 pending, not on sale (app/lib/services/playCatalogueSync.ts,
  /api/admin/books/play-sync, PlaySyncPanel on Admin → Books, scripts/play-sync-test.mjs 23/23; billing test 25/25; smoke 75/75).
  New/changed/unpublished/deleted books update Play after each admin save. New products stay DRAFT until prod .env.local has
  GOOGLE_PLAY_SYNC_ACTIVATE=1. AFTER BILLDESK APPROVAL (replaces step 3's bulk.mjs for books): activate plan_1 (bulk.mjs does it; refresh books.json first),
  set that env, reload pm2, press "Sync to Google Play".

## PARKED 2026-12-16 evening - TOUR GUIDE (owner: "tomorrow will see")
- Built + tested locally (smoke 85/85), NOT committed, NOT deployed: changes sit uncommitted in the laptop working tree (do not discard).
  app/components/tour/{SiteTour,TourButton}.tsx, app/styles/tour.css, data-tour marks in Navbar/BottomNav, "How to use" in Footer + More
  menu, tour.* strings (EN + KN, Kannada pending client review), tour checks in scripts/smoke-test.mjs.
- Previews: ~/Pictures/Tour-Guide-Preview/{phone,computer}.png. NEXT: owner looks, then on "yes" commit + push + deploy (no migration).

## Next steps — in order (owner will say "Google approved")
1. Verify the Play link returns 200 — check FROM THE SERVER (office network blocks laptop requests):
   `ssh -i ~/mykey.pem ubuntu@43.204.253.174 'curl -s -o /dev/null -w "%{http_code}\n" "https://play.google.com/store/apps/details?id=com.bhakthibookshelf.app"'`
2. Owner resubmits BillDesk via the **Resume** link in the BillDesk email (OTP login):
   - Business type: **Partnership Firm** (do NOT pick another type — PAN ABHFB4202F has "F" = firm, GST says
     Partnership; a different type = PAN/GST mismatch + false KYC).
   - "Is your partnership registered?" → **NO**. DECIDED 2026-12-09: client confirmed there is no Registrar of Firms
     registration; the partnership deed is the only document (registration is optional under the Indian Partnership Act 1932).
   - Upload the deed (~/Partnership Deed.pdf, clear colour scan) in the "Partnership Deed" slot.
   - Do NOT upload ~/BillDesk-Upload-2611242627/3-Partnership-Certificate-with-Deed-GST-Udyam.pdf again (self-made
     certificate, rejected twice). Never create/fake a Registrar certificate.
   - Mobile app URL: copy from the Play Store app page → Share → Copy.
   - If BillDesk still demands a certificate → draft email to onboarding@billdesk.com: firm unregistered (optional by
     law), deed + GST REG-06 attached.
3. After BillDesk approves: `cd ~/Play-Upload/scripts && node bulk.mjs` (re-upserts + ACTIVATES all products; refresh
   books.json first: `ssh -i ~/mykey.pem ubuntu@43.204.253.174 'curl -s http://localhost:3010/api/books' > books.json`).
   Prices/Buy appear in the app within ~5 min. Then: put listing screenshots 3+5 and "Buy" text back
   (docs/play-store-listing.md), set RTDN Pub/Sub env on prod, test purchase as licence tester.
4. Later: Admin auto-sync of Play products for new books (owner-approved plan) — until then rerun bulk.mjs after adding books.

## Useful
- Scripts: ~/Play-Upload/scripts (token, create, bulk [--no-activate], list, trackstatus = read-only release status).
- Service-account key: laptop ~/keystores/play-service-account.json (never commit/share).
- Owner screenshots: ~/Pictures/Screenshots ("check latest ss" = newest file).
- Every prod deploy: `pm2 scale bhakthi-app 1` BEFORE `npm run build` (2 GB RAM, OOM otherwise), scale back to 2 after.

## Update 2026-12-22
- **Tour guide DEPLOYED** `b664fbc` (owner said yes). Prod smoke 87/87 via tunnel; fresh browser shows English invite ("New here? / Show me around").
  Kannada tour strings still pending client review (Kannada UI is off).
- **BillDesk: physical verification DONE** (owner, 2026-12-22). Waiting for final clearance. Play link re-checked from server = 200.
- NEXT when owner says cleared: confirm Play Console → Settings → Payments profile shows no "Issue with account" on both merchant
  accounts → activate ONE ₹29 book → owner licence-tester test purchase on phone → then activate all (plan_1 via bulk.mjs,
  GOOGLE_PLAY_SYNC_ACTIVATE=1 on prod, pm2 reload, "Sync to Google Play") → listing screenshots 3+5 + buy text → RTDN env
  (GOOGLE_PLAY_RTDN_AUDIENCE / _EMAIL, not set yet).
- **Play badge + Android "Get app" bar DEPLOYED** `b8b9616` (owner OK 2026-12-22): footer = official Google Play badge, APK kept as a small
  "Or download the APK file directly" link; Android phone browsers get a top bar (server decides from user agent; cookie bb_play_banner=hide
  for 30 days after close/tap; hidden in our apps, admin, reader, checkout). Prod smoke 95/95.
  Still to do from the reachability list: promoter/WhatsApp messages → Play link; Kannada Play listing + short description;
  next app version: in-app review prompt, App Links (assetlinks.json), festival push notifications.
- **Play store listing updated 2026-12-22** (API edit committed, goes through Google review): en-IN new short description + "more than 200";
  NEW kn-IN page (ಭಕ್ತಿ ಬುಕ್‌ಶೆಲ್ಫ್). Scripts ~/Play-Upload/scripts/listing-{read,update}.mjs; texts + preview ~/Play-Upload/listing-kn/
  (old text backup live-before-2026-12-22.BACKUP.json). When buying goes live: add KN_BUY_LATER lines to kn-IN + buy text to en-IN.

## Update 2026-12-22 (late) - DAILY DEVOTION FEATURES, built + tested, NOT deployed
- Owner picked 2, 3, 4, 6, 8 from the ideas list: Parayana vow (/vows + reader banner + home card), shloka image for WhatsApp
  status (home "Today's Shloka"), Gift a book (/gift, /gift/order/<no>, /redeem; migration 038_gift_codes.sql), Japa counter
  (/japa), daily Panchanga (/panchanga + home strip). "Continue reading" and Night/Sepia already existed (04805c7).
- Local: panchanga-test 37/37, vows-test 21/21, gift-test 41/41, reader-vow-test 12/12, smoke 121/121, build OK.
  Previews ~/Pictures/Daily-Devotion-Preview/. Changes UNCOMMITTED in the laptop working tree.
- NEXT on owner "yes": commit + push; on prod `npm run migrate` (038), pm2 scale 1, build, scale 2, prod smoke; then check a gift
  card QR on prod opens https://bhakthibookshelf.in/redeem?code=... . Kannada strings pending client review.
- **DEPLOYED 2026-12-22** (owner said yes): `dedd3b6` + fix `2c3d283` (gift links hidden in all app builds), migration 038 on prod,
  backup /data/backups/pre-deploy-20261222-1751.dump, prod smoke 123/123 via tunnel. Still to verify with a real payment: owner
  buys 1 gift copy (₹29) → email lists the code → card QR opens bhakthibookshelf.in/redeem → redeem on a second account.
