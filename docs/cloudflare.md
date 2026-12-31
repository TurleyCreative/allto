# allto on Cloudflare: sign-in and keys

allto runs as one Cloudflare Worker (`workers/allto`) on your **Turley - app dev** account:
**https://allto.chris-hemsley.workers.dev**. It serves the app, the site agent's `/token`, and the Land Registry
parcels. GitHub Actions deploys it on every push to `main` (`.github/workflows/cloudflare.yml`).

**Who gets in**

| | Who |
|---|---|
| allto, Place (and its site agent) | Anyone with an `@turley.co.uk` email, via Cloudflare Access: they enter their email and type in a one-time code |
| Consultation and Present | The same, **plus a key** (the Worker secret `TEAM_KEY`). The key is remembered for 30 days on that browser, for that person |

The Worker also checks the Access login itself before issuing agent tokens, so nothing relies on Access alone.

## Set up (about 15 minutes, once)

1. **Let GitHub deploy.** Cloudflare: *My Profile > API Tokens > Create Token*, template **Edit Cloudflare
   Workers**. GitHub: *allto > Settings > Secrets and variables > Actions > Secrets > New repository secret*,
   name `CLOUDFLARE_API_TOKEN`. Then *Actions > Deploy to Cloudflare > Run workflow*. When it's green, allto is at
   the address above.
2. **The Worker's secrets.** Cloudflare: *Workers & Pages > allto > Settings > Variables and Secrets > Add*, type
   **Secret**:
   - `DIRECTLINE_SECRET`: the agent's web channel secret (the same one as before).
   - `TEAM_KEY`: the key for Consultation and Present. Pick something long; share it only with the team.
   - `ANTHROPIC_API_KEY` (optional): an Anthropic API key, for Place's *Masterplan > Drawing > Draft the
     masterplan*, which reads a masterplan drawing with Claude (Opus 5.5) through the Worker's `/draft-masterplan`
     route. The key stays on the Worker and never reaches the browser. Without it, drawings can still be laid over
     the map and traced; the draft button says the service is not set up. `/health` shows whether it is set.
3. **Sign-in with Cloudflare Access** (Zero Trust, free up to 50 users):
   - Cloudflare: *Zero Trust*. The first time, choose a team name (e.g. `turley`) and the Free plan.
   - *Settings > Authentication*: make sure **One-time PIN** is a login method.
   - *Access > Applications > Add an application > Self-hosted*: name `allto`, domain
     `allto.chris-hemsley.workers.dev`, session duration e.g. 1 week.
   - Policy: **Allow**, *Include* > **Emails ending in** > `@turley.co.uk`.
   - Save. Then from the application's *Overview*, note the **Application Audience (AUD) tag**, and your team
     domain (`<team>.cloudflareaccess.com`).
4. **Let the Worker check the login too.** In `workers/allto/wrangler.toml`, set `ACCESS_TEAM_DOMAIN` and
   `ACCESS_AUD` (they are not secret) and push; the action redeploys.
5. **Mapbox.** In your Mapbox account, add `https://allto.chris-hemsley.workers.dev` to the token's allowed URLs.
6. **Landstack in Place** (optional). Place's *Planning and market · Landstack* panel reads planning history,
   policy, constraints, connectivity, people, market, energy, biodiversity baseline and ownership for the red line,
   through the Worker, from Landstack's MCP server (`LANDSTACK_MCP_URL`, already set to `https://mcp.landstack.co.uk/mcp`).
   Landstack signs in with OAuth only (no keys). An admin connects once with their Landstack login and the whole team
   uses that connection; the tokens are kept, encrypted, in a Workers KV store and refresh themselves.
   - **The store.** Done: the Workers KV namespace `allto-landstack` is bound to the Worker as `LANDSTACK_KV` in
     `workers/allto/wrangler.toml`. (To set it up again elsewhere: *Storage & Databases > Workers KV > Create*, then
     put its ID there.)
   - **Who may connect** (optional): a secret `LANDSTACK_ADMINS` with the admins' emails, comma separated. Without it,
     anyone who has unlocked allto with the team key can connect or disconnect Landstack.
   - **Connect.** In Place, analyse any site, then *Read from Landstack > Connect Landstack*, and sign in to
     Landstack. You come back to Place; from then on anyone at Turley can read sites.
   - `/health` shows `landstack: sign-in (store ready)` once the store is bound. *Manage the Landstack connection*
     (under the panel) shows who connected it and disconnects. Answers are cached for a day per site. Nothing from
     Landstack goes into exports or consultation pages.
7. **Retire the public copy.** Once allto works on Cloudflare: GitHub *allto > Settings > Pages* > unpublish, so the
   GitHub Pages copy (open to anyone) goes away. The old `allto-agent-token` Worker can then be deleted.

## Day to day

- **Change the key:** set a new `TEAM_KEY`. Everyone has to enter the new one; old keys stop working at once.
- **Forget the key on a browser:** visit `/lock`.
- **Sign out:** the *Sign out* link in allto's header.
- **Named people instead of a shared key:** add a second Access application for the paths `/consultation` and
  `/present` with a policy listing those people's emails, then remove `TEAM_KEY`.

## Team projects (the shared project list)

The allto home page lists every project the team has saved, and Save and Open in each product reach it.
A team project is the same bundle as a `.allto` file (Consultation, Present and Place together), kept in the
R2 bucket `allto-projects` on the allto Worker. You can still download a `.allto` file from Save, or from
More on a project in the list.

**Switching it on.** The deploy makes the bucket itself. It needs R2 switched on for the Cloudflare account
(dashboard → R2 Object Storage; the free allowance is 10 GB) and the deploy token to have
*Workers R2 Storage: Edit* (the "Edit Cloudflare Workers" token template includes it). If either is missing,
the deploy still goes out, without team projects, and leaves a warning on the run; the home page says team
projects aren't switched on yet. Fix it and run the "Deploy to Cloudflare" workflow again.

**Roles.**
- *Admins* set up and design sites: they add projects to the list, delete them, change designs and manage
  the team (home page → Team and roles).
- *Editors* change the words: they open and save team projects, and Consultation and Present open for them
  in text-only mode (design tabs, add/delete buttons, drag handles and non-text controls are switched off).
  Text-only mode is enforced by the editor in the browser; the Worker itself stops editors adding, deleting
  or managing the team.
- Until someone is made admin, everyone is one. The home page offers "Make me the admin"; after that,
  anyone not listed is an editor. Admins can also be fixed in the Worker setting `ALLTO_ADMINS`
  (comma-separated emails) in the Cloudflare dashboard (Worker → Settings → Variables).

**Safety.**
- Every save keeps the version it replaces (the last 20). Home page → More → Earlier versions opens one;
  saving it makes it current again.
- Autosave: a team project open in Consultation, Present or Place saves itself back to the list about once a
  minute while it changes, and when the tab is hidden (Save → Turn autosave off, per browser). Autosaves send
  `X-Allto-Autosave: 1`; a run of them by one person keeps one version every 30 minutes instead of one per save,
  so the last 20 aren't all a minute apart. If someone else saved in between, autosave stops and says so;
  pressing Save then asks what to keep, as usual.
- If two people's saves cross, the second is combined with the first against the version both started from
  (kept in the browser as `allto:cloud-base`): changes only one of them made are kept from each, quietly. Where
  both changed the same thing, Save asks whose to keep there (or save a copy); an autosave stops and says so.
  Place, which holds its sites in memory, and a browser without that starting version, get the old choice: save
  theirs as a copy, open the other person's, or replace it.
- Pictures: a save stores each picture of 2 KB or more once in R2, at `assets/<sha256>`, and the project file holds
  `allto-asset:<type>:<sha256>` in its place (`POST /projects/assets/missing` says which are new, then each is
  `PUT /projects/assets/<sha256>`, checked against its hash). Opening and downloading put them back in, so a
  downloaded .allto file is complete on its own. Pictures aren't deleted with a project; they're small next to the
  10 GB free allowance.
- Working together live: `GET /projects/<id>/live` (a WebSocket, signed-in users, allto's own pages only) joins the
  project's room, a Durable Object (`ProjectRoom` in `src/room.js`, binding `ROOMS`, SQLite-backed so it runs on
  the free plan). It passes on who's there, selections and pointers, and puts everyone's changes in one order,
  keeping the last 500 for pages that reconnect. Rooms sleep between messages (hibernation), so an idle room costs
  nothing. Each save tells the room (`saved`) which change it included (`X-Allto-Seq`, stored with the project).
  The Worker deploy adds the binding; if the account refuses it, the workflow deploys without live rooms and says
  so in the run's log: everything else, including combining saves, works the same without them.
- Deleting moves the project to `bin/` in the bucket rather than erasing it. To bring one back, copy
  `bin/<id>.allto` to `p/<id>.allto` in the dashboard (R2 → allto-projects).
- Opening a team project over unsaved work asks first.

## Publishing Consultation sites (Cloudflare Pages)

Pages tab → Publish → **Publish** sends the site to Cloudflare Pages through the allto Worker
(`workers/allto/src/publish.js`). Each site becomes its own Pages project, `allto-<site name>`, first at
`allto-<site name>.pages.dev` and then at the client's own domain. Every page gets its own address
(`/faq/` and so on) carrying that page's title, description and share image for link previews.

**Switch it on (once, an admin, about 5 minutes):**

1. Cloudflare dashboard → My Profile → API Tokens → **Create Token** → **Create Custom Token**.
2. Name it `allto publishing`. Permissions: **Account → Cloudflare Pages → Edit**. For visitor numbers (the
   Visitors panel) add too: **Account → Account Analytics → Read** and the Web Analytics permission at **Edit** (the
   dashboard lists it under Account as *Web Analytics*; some accounts show it as *Real User Monitoring*). Nothing else.
   Account Resources: **Include → the allto account**. Leave IP filtering and TTL as you prefer. Create it and copy it.
   Without the analytics permissions, publishing still works and the Visitors panel says what's missing.
3. Workers & Pages → **allto** → Settings → Variables and Secrets → **Add** → type **Secret**, name
   `CF_PAGES_TOKEN`, paste the token, **Deploy**. (Or from `workers/allto`: `npx wrangler secret put CF_PAGES_TOKEN`.)
   Never paste the token into chat, a file or a commit.
4. Check `https://<allto address>/health`: `publishing` reads `ready`.

The account ID is already in `wrangler.toml` (`CF_ACCOUNT_ID`, not a secret). Only allto admins can publish; to let
editors publish too, add `PUBLISH_ROLE = "editor"` under `[vars]`.

**What publishing sends:** `index.html` and `<page>/index.html` for each page (the whole site opening on that page,
at a real address such as `/faq/`); `404.html` (the site's Page not found page); every picture as its own file under
`img/` (WebP where smaller, with an 800px copy of big pictures for phones, cached for a year); `sitemap.xml` and
`robots.txt` (or a robots.txt asking search engines to stay away, when Search and links says so); `_redirects` from
Search and links; and `_headers`. With Count visitors on, the first publish also makes a Cloudflare Web Analytics site
for it (`pubrum/<site name>.json` in project storage) and adds its cookie-free beacon to the pages.

**A client's own domain:** in the Publish panel, add a subdomain such as `consult.example.co.uk`. Whoever manages the
domain's DNS adds the CNAME record the panel shows (the name, pointing to `allto-<site name>.pages.dev`). Cloudflare
checks it and issues the certificate, usually within an hour; the panel shows the status. A bare domain
(`example.co.uk`) only works where the DNS provider allows a CNAME at the root, so a subdomain is simpler.

**Password pages:** a site with a password page also gets `_worker.js` (Pages Functions in advanced mode) and
`_routes.json`, so the script only runs for those pages' addresses. It holds a salted SHA-256 of the password, never the
password, and serves the page only with the right cookie. Nothing to set up.

**Previews and client comments:** Publish a preview goes to the Pages project's `preview` branch
(`preview.allto-<site name>.pages.dev`). The first time, the Worker gives the project's preview deployments an R2
binding `COMMENTS` to the bucket named by `PROJECTS_BUCKET` in `wrangler.toml` (the same bucket as project storage);
comments go to `comments/<site name>/`. If the token can't change that setting, the preview still publishes and the
panel says comments may not save; adding **Account → Workers R2 Storage → Edit** to the `allto publishing` token fixes it.

**Publish later:** the Worker has a cron trigger (`[triggers]` in `wrangler.toml`, every 10 minutes) that publishes any
scheduled site whose time has come. The built site waits in project storage at `pubsched/<site name>.json`; a failure
is kept at `pubschedfail/<site name>.json` and shown in the panel. Redeploy the Worker after updating so the cron and
the new routes are live (`npx wrangler deploy` from `workers/allto`, or the usual deploy).

**Security headers:** every published page is sent with `Strict-Transport-Security: max-age=31536000` (browsers
only use HTTPS for the site), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` and CSP
`frame-ancestors 'self'` (other sites can't frame it; Publish → Security → *Let other websites show this site in a
frame* takes these two off), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (no camera,
microphone, payment, USB) and CSP `upgrade-insecure-requests; base-uri 'self'`. They're in `_headers`, and `_worker.js`
adds the same ones to the answers it gives (Pages doesn't apply `_headers` to those). HSTS has no `includeSubDomains`
or `preload`, so it can't affect a client's other subdomains.

**Webhooks kept off the site:** a Power Automate flow's address carries its key (`sig=`), and Zapier, Make, Google
Apps Script and similar webhooks work the same way: anyone who has the address can send to it. So publishing finds
every webhook in the project (Responses flows, Have your say, Co-Design, scene questions, and any pasted into an Embed
block) and swaps it for the site's own `/__allto/hook/<id>`. The real addresses go to the Pages project as encrypted
variables (`HOOK_<ID>`, type secret, for production and preview), which only the site's `_worker.js` can read. The
worker passes on what's sent from the site itself (a POST must come from the same address; other sites get 403, at
most 5 MB) and returns the flow's answer. Read flows (GET) work the same way, and data sent in the address
(`?first_name=…`, which Zapier and Make read as fields) is passed on too. The addresses are never kept in project
storage or a publish record, and webhooks the site no longer uses are removed from the project at the next publish. If
a webhook would still be readable in any file (pasted in an unusual form), nothing is published. Publish → Security
lists the webhooks found. Sites published before this carried their webhooks in the page, and old deployments keep
them: create a new trigger URL for those flows (Power Automate: copy the flow, or remove and re-add the *When an HTTP
request is received* trigger), then publish again. No extra token permission: Cloudflare Pages → Edit covers it.

**Domain DNS (Publish → Domain DNS; admins only).** For domains in allto's Cloudflare account (bought through
Cloudflare Registrar, or added to the account), the panel lists the domain's records and can add, change or remove A,
AAAA, CNAME, TXT (SPF, DKIM, DMARC, verification codes), MX and CAA records. Set-ups in one click: *Connect this site*
(adds the bare domain and `www.` to the site, with proxied CNAMEs to `allto-<site>.pages.dev`, replacing any parked
records after asking), *Email: Google Workspace* (MX, SPF, DMARC at quarantine, and the DKIM key and verification code
from Settings → Domain and email), *Add a DKIM key* and *No email: lock it down* (null MX, `v=spf1 -all`, DMARC
reject, an empty DKIM key) for a domain nobody uses for email. It also switches on DNSSEC, Always Use HTTPS and minimum
TLS 1.2. Every change is logged to project storage at `dnslog/<domain>/` (who, when, before and after), and the panel
shows recent changes. The Worker code is `workers/allto/src/dns.js`.

To switch it on, the Worker's token needs DNS permissions. Either edit the `allto publishing` token (My Profile → API
Tokens → Edit) and add, as Zone permissions, **Zone → Zone → Read**, **Zone → DNS → Edit** and **Zone → Zone Settings →
Edit**, with Zone Resources **Include → All zones from an account → the allto account** (or only specific zones); or
make a separate token with just those and save it as the Worker secret `CF_DNS_TOKEN` (it's used instead of
`CF_PAGES_TOKEN` for DNS). To keep some domains out of reach (the company's own main domain, say), list the ones allto
may manage under `[vars]`: `DNS_ZONES = "riverside.co.uk, other-scheme.co.uk"`. Without the permissions the panel says
which one is missing.

**Ready to go public (Publish panel):** a checklist from the site, its last publish, its domain and (for admins) the
domain's DNS: site check clear, everything published, no site password, search engines allowed, a privacy notice
linked, domain live with HTTPS, bare and `www.` both connected, security headers on, DNSSEC, Always Use HTTPS and TLS
1.2, and email either set up properly (one SPF record, DKIM, DMARC beyond `p=none`) or locked down.

**Taking a site down:** remove its domains in the Publish panel; to delete the site itself, delete the
`allto-<site name>` project under Workers & Pages in the dashboard. Each site's record (who published it, when) is in
the project storage at `pub/<site name>.json`.
