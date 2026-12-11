# Stampd Bahamas — Beta Test Guide

A full end-to-end test script: set up realistic merchant and customer accounts,
then walk every flow a real user will hit. Run it top to bottom once, then keep
it around as a regression checklist before each new TestFlight build.

**What you need before starting:**

- [ ] The latest build installed from TestFlight on a real iPhone
- [ ] A laptop/desktop browser for the merchant dashboard: https://www.stampdbahamas.com
- [ ] Access to the Supabase dashboard (for approval fallback + verifying data)
- [ ] Your Gmail inbox open — all test accounts use plus-addressing (below)

**The email trick:** Gmail treats `knowlesjr95+anything@gmail.com` as a separate
address that still lands in your normal inbox. Supabase sees each as a distinct
account, so you can create every test account below without needing new inboxes.

---

## 1. The cast of accounts

| Account | Email | Type | Purpose |
|---|---|---|---|
| Da Coffee Spot | `knowlesjr95+coffee@gmail.com` | Business merchant | Simple 1-tier card (e.g. 10 stamps → free coffee) |
| Island Cutz Barbershop | `knowlesjr95+shop@gmail.com` | Business merchant | Multi-tier card (e.g. 5 → 25% off, 10 → free cut) |
| Marcus the Barber | `knowlesjr95+marcus@gmail.com` | Individual / Pro | Tests the Pros flow: trade, workplace, circular avatar, navy card |
| Ana (customer) | `knowlesjr95+ana@gmail.com` | Consumer (mobile) | Primary test customer, joins all 3 programs |
| Ben (customer) | `knowlesjr95+ben@gmail.com` | Consumer (mobile) | Second customer: sign-out/sign-in switching, cache isolation |

Use one password for everything (it's a test bench). Write it down.

---

## 2. Phase 1 — Merchant setup (web)

Repeat for all three merchants. Expected time: ~5 min each.

### 2.1 Register + confirm

- [ ] Go to `stampdbahamas.com/merchants` → sign up with the `+coffee` email and a business name
- [ ] "Check your email" screen appears
- [ ] Open the confirmation email → click the link
- [ ] You land on `stampdbahamas.com/confirmed` and see **"Email confirmed"** with a **Continue to dashboard** button (NOT a blank page, NOT a login form that ignores you)

### 2.2 Onboarding wizard

- [ ] Step 1 (Welcome): for the two shops pick **"I run a business"**; for Marcus pick **"I work for myself"**
- [ ] Step 2 (Card): Coffee Spot = single tier (10 stamps → "Free Coffee", visit label "drink"). Island Cutz = two tiers (5 → "25% Off", 10 → "Free Haircut", label "cut"). Marcus = single tier (8 → "Free Cut", label "cut")
- [ ] Live preview matches what you configured (teal card for businesses, navy for Marcus)
- [ ] Step 3 (Profile): fill name, category/trade, address (note: address is NOT required for Marcus — confirm the form doesn't demand it). For Marcus set a workplace ("@ Island Cutz, Freeport") and upload a photo
- [ ] Step 4 shows the setup summary with "Pending approval"

### 2.3 Approve the merchants

New merchants are `is_active = false` and cannot stamp until approved.

- [ ] Sign in with your admin account and open `stampdbahamas.com/admin` → approve all three
- [ ] Fallback if admin access misbehaves (that's a bug — log it): Supabase → Table Editor → `merchants` → set `is_active = true`
- [ ] Back in each merchant dashboard: the "pending approval" banner is gone and `/stamp` is usable

---

## 3. Phase 2 — Customer setup (mobile)

- [ ] Open the TestFlight build → welcome screen (image, "Grand Bahama" chip) looks right
- [ ] **Social sign-in (v1.0.3)**: welcome screen shows "Continue with Apple" (iPhone only) and "Continue with Google" with the official multicolor G; same buttons on the login screen above an "or use email" divider
- [ ] **Continue with Google** → native account sheet → picks account → lands on Home signed in; first/last name filled on Profile (no complete-profile detour); no email confirmation step anywhere
- [ ] **Continue with Apple** (iPhone) → Face ID sheet → lands on Home; if "Hide My Email" was chosen, everything still works; name captured on FIRST sign-in
- [ ] Cancelling either sheet returns quietly to the screen — no error banner
- [ ] Social account earns a stamp + gets pushes like any email account (registerPushToken ran on sign-in)
- [ ] Sign up as Ana (`+ana`) — first/last name, email, password
- [ ] **Name profanity filter**: try a vulgar first name (e.g. `Sh1t`) at sign-up → inline error "That name can't be used…" and nothing saves; a real name that merely contains a rude substring (e.g. `Cassandra`, `Dickson`) is accepted. Same check on Profile → edit name.
- [ ] **iOS should NOT hijack the password field with the yellow "strong password" overlay** — you type your own password
- [ ] Terms checkbox is required before the button works
- [ ] "Check your email" state appears → open the email on ANY device (try the laptop deliberately) → link lands on `stampdbahamas.com/confirmed` → "open the Stampd app and sign in"
- [ ] Back in the app: sign in → you land on Home with **no flash of the welcome screen** in between
- [ ] Home shows your PIN card — tap to reveal/mask, tap copy, toast appears
- [ ] Repeat for Ben on the same phone later (Phase 6) or a second device now

---

## 4. Phase 3 — The core loop: stamping

Merchant side: laptop on `/stamp`. Customer side: phone on Home (PIN visible).

### 4.1 Stamp by personal PIN

- [ ] On Coffee Spot's `/stamp`, type Ana's 6-digit PIN → her name and card status appear
- [ ] Issue 1 stamp → success screen with new count
- [ ] On Ana's phone: pull to refresh → stamp count updated on Home stats, hero carousel slide, and card detail
- [ ] Ana got an in-app notification for the stamp
- [ ] Immediately try to stamp Ana again → **cooldown warning** appears ("stamped X seconds ago") with an override option
- [ ] Use the override → stamp goes through (you'll need this to fill cards fast in Phase 5)
- [ ] Try a garbage PIN (000000) → clean "No customer found" error, no crash

### 4.2 Guest PIN (customer-entered code)

- [ ] On `/stamp`, generate a guest PIN → code + expiry shown, copy works
- [ ] Ana: open the Coffee Spot card in the app → enter the code → stamp lands
- [ ] Try the same code again → "invalid or expired" error (single use)
- [ ] **Double-count check:** after a guest-PIN stamp, the card count went up by exactly 1 (this path had a double-counting bug that was fixed — verify it stayed fixed)

### 4.3 Multiple cards

- [ ] Stamp Ana from all three merchants
- [ ] Discover: all three appear; Marcus shows under the **Pros** chip with a circular photo and his workplace; "with Marcus" style copy on his detail page
- [ ] My Cards: three cards stack, swipe/tap to expand, no white flash or stretch on the bounce
- [ ] Home hero carousel: card slides + Get Started slides **auto-advance every ~4s**, touching one pauses it, it resumes ~10s after you let go

---

## 5. Phase 4 — Full card and reward redemption

- [ ] Fill Ana's Coffee Spot card to 10/10 (use cooldown override repeatedly)
- [ ] At 10/10: hero slide flips to "Claim your Free Coffee"; Rewards tab shows a ticket, "Ready to redeem" count is 1
- [ ] Island Cutz multi-tier: at 5 stamps the 25%-off tier reward appears while the card keeps counting toward 10
- [ ] **Tier editing survives:** on the dashboard `/card` page, edit the tiers (change a title, add a third tier) → save → reload the page and check the mobile card detail: ALL tiers are still there with the right thresholds (this page used to silently collapse multi-tier cards into one tier)
- [ ] Tap the reward ticket → "Show this to redeem" sheet opens (this is what a customer shows at the counter)
- [ ] Merchant side: Customers page → open Ana's drawer → pending reward is listed → mark it **redeemed**
- [ ] Ana's app: reward moves to history as "Redeemed", she gets a notification
- [ ] Ana's card reset for a new cycle; her lifetime totals (Home stats "Rewards"/"Stamps") did NOT reset
- [ ] Merchant dashboard/analytics reflect the stamps + redemption

---

## 6. Phase 5 — Auth flows (the fragile stuff)

### 6.1 Password reset (consumer, web-handled)

- [ ] App → Sign in → "Forgot password" → enter Ana's email → "Check your email"
- [ ] Open the email link on the laptop → `stampdbahamas.com/reset-password` shows the form
- [ ] Set a new password → success says **"open the Stampd app and sign in"** — it must NOT redirect to the merchant dashboard
- [ ] **Critical:** go to `stampdbahamas.com/dashboard` in that same browser tab right after — you should be signed out / sent to login, and under no circumstances should a merchant account get created for Ana (check Supabase `merchants` table: no row for Ana)
- [ ] Sign into the app with the NEW password → works. Old password → rejected
- [ ] Open a reset link a second time (or an old one) → "Link expired" state, not a broken form

### 6.2 Wrong door

- [ ] Sign in at `stampdbahamas.com/login` with Ana's credentials → you get the **"This dashboard is for businesses"** screen with a sign-out button — not merchant onboarding
- [ ] Again check `merchants` table: still no row for Ana

### 6.3 Merchant password reset

- [ ] Same reset flow with Coffee Spot's email → after resetting, it DOES continue to the dashboard

### 6.4 Session persistence + switching

- [ ] Force-quit the app, reopen → still signed in as Ana, straight to Home, no welcome flash
- [ ] Sign out → welcome screen appears **once** (no double-render)
- [ ] Sign in as Ben → Home shows Ben's (empty) data — **none of Ana's cards, stats, or PIN leak through** (cache isolation)
- [ ] Sign back in as Ana → everything's still there

### 6.5 Counter mode (kiosk)

- [ ] Dashboard Settings → Counter mode → "Turn on counter mode" → you land on the Stamp page with a minimal header ("Counter mode" badge, Exit button) and no sidebar
- [ ] Try to reach `/dashboard`, `/customers`, `/settings` by typing the URL → every one of them bounces you straight back to `/stamp`
- [ ] Stamping still works fully: staff picker, staff PIN (if required), quantity, guest PIN
- [ ] **Redeem from the counter**: enter the PIN of a customer with a pending reward → gold "Ready to redeem" block appears on the found card → Redeem (staff PIN gate applies if on) → "Reward Redeemed" screen; customer gets the in-app/push confirmation and the reward shows Redeemed in their history
- [ ] **Redeem at the earned moment**: issue a card-completing stamp → success screen shows a gold "Mark as Redeemed" button → one tap redeems without re-entering the customer PIN
- [ ] Redeeming the same reward twice fails cleanly ("already redeemed")
- [ ] **Staff PIN is server-verified (hashed)**: with "Require staff PIN" on, a WRONG staff PIN is rejected, the RIGHT one passes; in Supabase, `staff.pin` is NULL and `staff.pin_hash` starts with `$2a$` for that staff member
- [ ] **Forgotten PIN recovery**: Settings → staff list → key icon → set a new 4-digit PIN → old PIN stops working on the Stamp page, new one passes; the same flow adds a PIN to a "No PIN — can't stamp" staff member
- [ ] **Redemption attribution**: after a redeem, the `rewards` row has `redeemed_by_staff_id` set to the staff member who confirmed it
- [ ] Refresh the page → still locked (survives reload)
- [ ] Exit with a WRONG password → "Incorrect password", still locked
- [ ] Exit with the right password → full dashboard is back
- [ ] Check another browser/device on the same account while one is locked → it is NOT locked (counter mode is per-device)

### 6.6 Account deletion

- [ ] Ben: Profile → delete account → confirm → signed out to welcome
- [ ] **About section (v1.0.1)**: Profile shows ABOUT card — "Rate Stampd" (Android only) opens the Play Store listing; Privacy Policy and Terms of Service open stampdbahamas.com/privacy and /terms in the browser
- [ ] **First-run walkthrough (v1.0.2)**: on a fresh install (or Profile → App tour), Home shows a 3-step spotlight tour — PIN card, PIN/Cards toggle, then the tab bar. Spotlight hole lines up with each element (check a small phone AND a tall phone), Skip dismisses instantly, finishing (or skipping) means it never auto-shows again. Sign out/in does NOT replay it.
- [ ] **Report a problem (v1.0.2)**: Profile → About → Report a problem opens the email app to infoteam@ryknotechsolutions.com with a prefilled subject and an "App: Stampd v1.0.2 (platform)" footer
- [ ] **Rate prompt (v1.0.2)**: after a reward has been redeemed for the account, opening the Rewards tab triggers the native in-app review card once (Google may suppress it if shown recently — this is expected; the manual Profile → Rate Stampd row always works)
- [ ] **Warm palette check (v1.0.1)**: placeholders, dividers, and muted icons across auth screens, Discover, Home, Rewards, History and Notifications no longer show the old blue-gray tint (all warm ink tones on cream)
- [ ] Try signing in as Ben → rejected (account gone)
- [ ] Supabase: Ben's rows are gone from `users`/`memberships`

---

## 7. Phase 6 — Rough conditions

- [ ] **Offline counter:** merchant laptop/tablet — kill the wifi, enter a customer PIN on `/stamp` → stamp queues with a clear offline notice; restore wifi → queue flushes automatically and the stamp appears on the customer's phone
- [ ] **Dead zone app behavior:** phone in airplane mode → app opens, cached Home/Cards data still renders (no infinite spinners, no crash); restore network → pull to refresh works
- [ ] **Slow images:** first open of Discover — logos fade in; second visit — instant (cache)
- [ ] **Push notifications**: after installing the build made AFTER the APNs key was added — sign in, tap Allow on the permission prompt, then verify a row exists in `push_tokens`; stamp Ana while the app is backgrounded → lock-screen push arrives; fill her card → reward push arrives
- [ ] **Notifications-off banner**: turn Stampd notifications OFF in iOS Settings → Profile tab shows the amber "Push notifications are off" banner → tap Turn on → lands directly on Stampd's iOS Settings page → enable → return to the app → banner disappears and a `push_tokens` row appears without reinstalling
- [ ] **Live stamp moment (app open)**: with the customer's app OPEN, stamp them from the dashboard → within ~1s a branded toast drops from the top ("Stamp at …, 4 of 7"), a haptic fires, and the card on Home/My Cards ticks up WITHOUT a manual refresh; tapping the toast opens Notifications; no duplicate OS banner appears while the app is foregrounded
- [ ] **Reward moment**: fill the card with the app open → the toast shows the reward (gift icon), a stronger success haptic fires
- [ ] **Merchant nudge push**: Customers → open a customer → send nudge → push arrives on their phone; a second nudge within 14 days is refused (cooldown)
- [ ] **Auto "almost there" reminder** (runs daily 16:30 UTC): to force one, run `select public.send_progress_reminders(0.0, 0)` in Supabase SQL editor → customers with part-filled cards get a "So close at …" push + feed entry (each user/merchant pair is then on the shared 14-day cooldown)

---

## 7b. Islands and gift cards (1.0.6)

**Islands**
- [ ] Fresh sign-up: Complete profile asks "Which island are you on?" (Grand Bahama preselected) → pick Nassau → Home badge reads Nassau, Discover shows only Nassau shops (Island Cutz is the test shop there)
- [ ] Existing account updating from 1.0.5: opens with no prompt, badge reads Grand Bahama, Discover unchanged
- [ ] Tap the Home badge → picker sheet → switch island → Discover, Today and the "N businesses in …" line follow at once; kill and reopen the app → the choice sticks; the dashboard Settings for that user shows the same island
- [ ] Discover on an island with nothing: "Nothing in … yet" with the switch-islands hint, no spinner left running

**Gift cards** (Island Cutz has gift cards on; use the dashboard → Gift cards → Issue)
- [ ] Issue a $25 card with an email → the email arrives from "Island Cutz Barbershop via Stampd" with the ribbon card image; "Add it to Stampd" opens the app on the claim screen with the code filled in (after install: sign in first, then it lands on claim)
- [ ] Rewards → "Have a gift card code?" → type the 8-character code → preview shows the card → Add → seal cracks, card flips, amount lands, note types → "See my card"
- [ ] Rewards header shows the Gift cards count; the GIFT CARDS section lists it with the balance; Island Cutz's card page shows the gold "gift card balance" row
- [ ] Card screen → "Show code" → 6-digit code with the 60-second countdown → dashboard Redeem with that code and an amount → balance drops on the phone after pull-to-refresh; history lists the redeem
- [ ] Wrong code 3 times → clear error, no crash; the same code claimed again → opens the card you already hold
- [ ] Share from a sent card (buyer side) → message has the www.stampdbahamas.com/g/… link; tapping it on a phone with the app opens the app, without the app it opens the web preview page with store buttons

---

## 7c. Card screen, My Cards, Rewards and the two sheets (next build)

- [ ] **Card screen**: under the card there is a white **Show my PIN** button. It opens a sheet with the same Member Pass card as Home, your real PIN and name, and "At (shop)" with the number of your next stamp
- [ ] Card screen: **How this card works** shows what earns a stamp, what you get, and the shop. A card with two reward levels lists both
- [ ] Card screen: the whole screen scrolls as one, the shop name and the X stay at the top, and the X still exits to the tabs
- [ ] **My Cards** with 2+ cards: pills for All / Reward ready / In progress, each with a count. A pill with nothing behind it is not shown. Tapping one narrows the stack; the first card in it opens
- [ ] My Cards: a dashed **Find more shops** tile ends the stack and goes to Discover. A dark **Show my PIN** pill floats at the bottom and never hides the last card when you scroll to the end
- [ ] My Cards on a brand-new account: a dashed outline of a card, "Get your first stamp", and two buttons (Find shops near you, Show my PIN). No pills, no floating pill
- [ ] **Rewards** on a brand-new account: "Your first reward starts with a stamp", a Find shops button, and How it works with three icons (no 01 02 03)
- [ ] Rewards with cards but nothing ready: a dashed "Nothing ready yet" row naming how far the closest reward is, View your cards, **Coming up** (closest two, with a lock), and one line under History
- [ ] Rewards with a reward ready: tickets as before, then View your cards, Coming up, History. Tapping a Coming up row opens that card
- [ ] **Redeem sheet**: the same golden ticket opens from a Rewards ticket and from the gold Claim button on a card. No drag handle, an X to close, shop logo and expiry on the ticket
- [ ] Two rewards waiting at one shop: the sheet says 1 of 2 and swipes to the second
- [ ] With the redeem sheet open on the phone, redeem that reward from the merchant side: the ticket turns into a stamped **Redeemed** ticket with the time, without closing the sheet
- [ ] Sign out, sign in as a different customer, open Show my PIN: it shows the new customer's PIN, never the last one's

## 7d. Home, Discover, Profile, history, notifications, posts, gift card (next build)

- [ ] **Home** with a reward waiting: a gold "Ready to use" card sits where the two counters were, naming the reward and shop. Tapping it opens that card. Redeem the reward: the two counters come back
- [ ] Home with no reward waiting: the Rewards and Stamps counters show as before. The moving carousel, the photo banner and its dot are all still there
- [ ] Home: the bell (top right, where the menu icon was) opens Notifications. A gold dot shows on it when something new has arrived, and clears after you have been to Notifications
- [ ] **Discover**: the island is the same outlined pill as on Home. Shops you collect at lead the list, keep their green tick, and show "Your card · 2 of 7" (plus "1 reward ready" in gold when one is) in place of the two pills
- [ ] Discover: a "Your spots" pill with a count sits after All and before Pros, only once you hold a card. With no cards it is not shown
- [ ] Discover with posts today: an "On today" row of post tiles you can swipe, with "See all". It hides while you search or filter. A shop that posted today carries a gold POSTED TODAY tag
- [ ] Discover: a shop with a cover photo shows it across the top of its card under a light tint; a shop without one looks as before
- [ ] The stamp rule still reads right on Discover and the shop page for a shop priced by spend ("A $20 purchase = 1 stamp"), and "10 =" is never cut off
- [ ] **Profile**: your name is the title, with your totals under it and a SINCE tag. Three shortcuts: My PIN (opens the PIN sheet), History, Notifications (gold count when there is something new)
- [ ] Profile: "Your spots" shows each shop you collect at with its logo and "2 of 7", a gold dot where a reward waits; tapping one opens that card. With no cards it says "No spots yet"
- [ ] Profile: Name is one row that opens the edit sheet. Island opens the island picker and changes what Discover shows. Report a problem carries the real app version
- [ ] **Stamp history**: teal top with three counts, pills for All / Stamps / Rewards, entries grouped by month, rewards earned and used in the same list, and tapping a row opens that card. Times read "3:15 PM", not "03:15 PM"
- [ ] **Notifications**: teal top. Anything that arrived since you last looked is tinted with a dot and counted ("2 NEW"); Mark all read clears them, and so does leaving the screen. Tapping a row opens the card, the shop, or Rewards
- [ ] Notifications with push switched off in the phone's settings: the amber "Push is off" card shows here as well as on Profile
- [ ] **Today**: posts from your spots are wide cards (flyer, shop, when it was posted). "Earns a stamp" and "Your card 1 of 10" show only on a post the shop marked as earning a stamp
- [ ] **A post that earns a stamp**, opened: a row for the shop with your card's count, then Show my PIN as the main button, with Call and Directions under it. The words are not repeated under a text-only flyer, and "Stop by!" is gone
- [ ] **A plain post**, opened: no stamp line and no PIN button; Call is the main button
- [ ] **Gift card**: "Show code to pay with it" stays at the bottom of the screen however long the history is. One small card shows what is used and "Good until" the date

---

## 7e. Business page and fixes from the first phone pass (1.0.7)

- [ ] **Business page, no card yet**: under "Earn … here" are three icon steps (speech bubble, stamp, ticket), then the two pills. "Show my PIN" opens the PIN sheet on the spot, it does not jump to Home. The card preview shows 0/10
- [ ] **Business page, a card you hold**: YOUR CARD with the count on it, then two rows (Show my PIN, Open my card), then one centred line of totals. No "You're a member" box
- [ ] Same page with a reward waiting there: a gold "Claim your …" strip under the card opens the redeem ticket. Have it redeemed at the counter: the ticket stamps Redeemed and the strip goes away
- [ ] **Card screen**: the lower sheet is cream with white cards. Totals are one centred line. Each card's stamps sit in one white card with the date on the right. "Card filled" is a slim pale-gold strip. The Posts button reads "Posts on" or "Posts off"
- [ ] **Stamps** on every loyalty card are full size and start from the left, as before 1.0.7
- [ ] **Home**: the bell is on the top row, across from the island switcher
- [ ] **Discover**: the search box reads "Search businesses" with normal letter spacing. Your own card's pills are the same soft teal and soft gold as the rest. The count line has no "your spots first"
- [ ] The Done button on the PIN sheet is the same green as the other buttons

## 7f. One gift card code (1.0.8)

One code per card: the code from the sale is the code typed at the counter. Test on Island Cutz only.

- [ ] Issue a $25 card (dashboard or Stampd Business). The issued screen says the code is also what they show to spend
- [ ] **Before claiming**: type that code on Redeem → "Not claimed yet. Ask them to add it in the Stampd app." and nothing is taken (balance and history unchanged)
- [ ] Claim it in the app (Rewards → "Have a gift card code?"). Card screen → "Show code to pay with it" → the same XXXX-XXXX code, no countdown
- [ ] Type it on Redeem (dashes or not, small letters or capitals) → the holder and balance show → take $10 → phone shows $15 left, a push arrives, a stamp lands
- [ ] Take the last $15 → "card completed". Type the code again → "This card is completed"
- [ ] Outstanding and history → Cards: Open / Completed / Cancelled. The used card sits under Completed with its code; no delete anywhere
- [ ] Issue one "by mistake" → Cancel card → it moves to Cancelled with the reason. Its code on Redeem → "This card was cancelled"
- [ ] A code from another business, or a made-up one → "No gift card at this business matches that code"
- [ ] **Old app still works**: a phone on 1.0.7 shows the 6-digit changing code → type the six digits on Redeem, tap Look up → works as before
- [ ] The buyer's view of a card someone else claimed (Rewards → sent) shows no code
- [ ] Update from 1.0.7 with a gift card already held: the app opens with no crash and the card shows its code

---

## 8. Sweep before sign-off

- [ ] Visit labels pluralize correctly everywhere ("1 cut", "3 cuts", never "classs")
- [ ] Merchant brand colors render on cards with readable text (try a light card color from `/card` to test adaptive text)
- [ ] Cover photo: upload one in dashboard Settings → Business profile → it appears behind the header on that merchant's page in the app (replace it once too — the app must show the NEW photo, not a cached old one)
- [ ] No screen shows raw error JSON, "[object Object]", or a dead spinner anywhere in the run
- [ ] New app icon on the home screen (stamp card, not the star), splash shows the card mark on teal
- [ ] Merchant PWA: on a phone, dashboard Settings → "Stampd on your phone" → install (iOS: Safari Share → Add to Home Screen) → opens full screen from its own stamp-card icon, stamping + counter mode work inside it

---

## 9. Bug log

Copy a row per issue as you go. Severity: **P0** blocks launch, **P1** fix before public beta, **P2** cosmetic/later.

| # | Where (screen/flow) | What happened | Expected | Severity |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |

**When you hit something:** screenshot it, note which account you were on and the
exact step number above. Sentry catches crashes automatically, but UX bugs only
get caught here.
