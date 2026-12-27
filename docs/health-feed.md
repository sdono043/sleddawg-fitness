# Private daily health feed

iPhone Shortcut → `daily-health` Edge Function (checks token, validates, upserts) →
`public.daily_health` → Recovery panel on the scorecard, after sign-in.

| Credential | Where it lives | What it can do |
|---|---|---|
| Health token | Supabase secret `HEALTH_INGEST_TOKEN`, and your Shortcut | Add or update days in `daily_health`. It cannot read anything. |
| Your login | Supabase Auth | Read `daily_health`. It cannot change anything. |
| Publishable key | `recovery.js` (public by design) | Nothing without your login |
| Secret / service key | Supabase only, never copied anywhere | Used inside the function |

## Set up Supabase (once)

Use a project of its own: the sign-up switch applies to every app in a project.

1. Run `supabase/migrations/20261227000000_daily_health.sql`.
2. **Authentication → Sign In / Providers**: turn off **Allow new users to sign up**
   and **Allow anonymous sign-ins**.
3. **Authentication → Users → Add user**: create your account with a long, unique password.
4. Make that account the owner, in the SQL editor (don't commit your email):
   ```sql
   insert into private.health_owner (user_id)
   select id from auth.users where email = 'YOUR_EMAIL';
   ```
5. Generate a token with `openssl rand -hex 32` (or 64 random characters from a password
   manager). Save it in your password manager, then under **Edge Functions → Secrets** as
   `HEALTH_INGEST_TOKEN`.
6. Deploy `supabase/functions/daily-health` with JWT verification **off**.
   The function checks its own token.
7. Put the project URL and **publishable** key in `CONFIG` at the top of `recovery.js`.

To replace the token, repeat step 5 and update the Shortcut. The old one stops working.

## Build the iPhone Shortcut

You need the project URL and the health token. Labels vary slightly between iOS versions.
Rename each result (tap it → Rename) as shown, so the last step is easy.

**Shortcuts → + → name it "Send Health".** Add these actions in order:

1. **Date**: Current Date.
2. **Format Date**: Date Format **Custom**, Format String `yyyy-MM-dd`. Rename the result **Day**.

*Sleep*

3. **Find Health Samples**, with **All** of these filters:
   - Type is **Sleep**
   - Start Date is in the last **16 hours**
   - Value is not **In Bed**
   - Value is not **Awake**
   - Source is **your Apple Watch** (stops phone and watch being counted twice)
4. **Repeat with Each** over those Health Samples. Inside the loop, one action:
   - **Get Time Between Dates**: from Repeat Item → **Start Date**, to Repeat Item → **End Date**, in **Minutes**.
5. After End Repeat, **Calculate Statistics**: **Sum** of **Repeat Results**.
6. **Calculate**: Sum **÷ 60**.
7. **Round Number**: to **Hundredths**. Rename the result **Sleep**.

*Resting heart rate*

8. **Find Health Samples**: Type is **Resting Heart Rate**, Start Date is **today**,
   Sort by **Start Date**, **Latest First**, Limit **1**.
9. **Get Details of Health Samples**: **Value**. Rename the result **Resting**.

*HRV*

10. **Find Health Samples**: Type is **Heart Rate Variability**, Start Date is in the last **16 hours**.
11. **Get Details of Health Samples**: **Value**.
12. **Calculate Statistics**: **Average**. Rename the result **HRV**.

*Send*

13. **Get Contents of URL**: `https://YOUR-PROJECT-REF.supabase.co/functions/v1/daily-health`.
    Tap the arrow to expand it:
    - Method: **POST**
    - Headers: `x-health-token` = your token
    - Request Body: **JSON**, with four **Text** fields. The names must match exactly:

      | Key | Value |
      |---|---|
      | `date` | Day |
      | `sleep_hours` | Sleep |
      | `resting_hr` | Resting |
      | `hrv_ms` | HRV |
14. **Show Notification**: Contents of URL.

**Try it.** Tap ▶ and allow Health access and the connection to your Supabase address.
You should see `"ok":true` and the names of the readings saved. Compare the scorecard with the Health app.

**Run it daily.** Automation tab → **+** → **Time of Day** → a time you are normally using your
phone, such as 10:00 AM → Daily → **Run Immediately** → choose **Send Health**.

iPhones block Health data while locked, so a locked run saves nothing. If that happens often,
use the **App** trigger instead (an app you open every morning, "Is Opened"). Running more than
once is fine: each run updates the same day, and missing readings never erase saved ones.

Don't share the Shortcut or its iCloud link: it contains your token.

| Reply | Meaning |
|---|---|
| `bad token` | The header name or token is wrong. Check for a trailing space. |
| `no readings to save` | Phone was locked, Health access is off, or the watch hasn't synced |
| `... must be a number` | A field holds the whole sample. Pick its **Value**. |
| `... must be between ...` | Wrong unit. Sleep must be in hours. |
| `not configured` | `HEALTH_INGEST_TOKEN` is missing or under 32 characters |

## Test

`deno test supabase/functions/daily-health/` checks validation with fake values.
