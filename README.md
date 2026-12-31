# allto

One project, three ways to work on it.

| Product | Path | What it does | State |
|---|---|---|---|
| **allto: Consultation** | `public/consultation/` | Builds the public consultation site: scenes, map, markers, zones, questions, co-design and feedback. Publishes a standalone site. | In use (from `alltodev/editor-scr.html`) |
| **allto: Present** | `present/` → `public/consultation/?mode=present` | The consultation editor without the consultation: scenes, map and the published site, with no questions, feedback or co-design. Its own project (`present:project`). A place appraisal sent from Place arrives as scenes. | In use |
| **allto: Place** | `ultrahand/` | Design and constraints: red line, study area, planning designations, plan / 3D / axonometric / atlas / eye level, building passports, SVG drawings. | New |

The home page (`index.html`) shows the current project and links the three.

## The shared project

Every page loads `public/shared/allto.js`, which provides `window.Allto`:

- **The project** lives in this browser under `allto:project`: `{ name, place, redLine, updatedAt, source }`.
- **The red line is drawn once.** Draw or import it in Consultation or Place and the other picks it up when it next opens, or straight away if it's open in another tab. A short notice says where it came from.
- **Consultation** shares its site title (as the project name), subtitle (as the place) and red line. Only the red line flows back in, so a public site's curated title is never overwritten. The editor exposes `window.alltoEditor` (one line at the end of its script) and `public/shared/consultation-bridge.js` does the rest.
- **Place** shares its red line and, once analysed, the place. A red line from elsewhere replaces its own and clears the old analysis.
- **The product switcher** (allto* logo, then Consultation · Present · Place) and the project chip come from the same file, so every product carries the same top bar.

## Team projects

The home page lists every project the team has saved to allto, with who saved it and when. Save and Open in
Consultation, Present and Place reach the same list (or a `.allto` file). Admins add and design projects;
editors open them in text-only mode and change the words. Every save keeps the one before; if two people
save the same project, the second is asked what to do. Set up and details: [docs/cloudflare.md](docs/cloudflare.md#team-projects-the-shared-project-list).

In the consultation editor the allto logo (top left) goes back to this list. Leaving the project there, or closing
or reloading the tab, first offers to save it to team projects and to publish changes that aren't on the live site
yet (only when there are some). New asks what you're making: a website with a map story, the map story only, a
company or event website, a blank website, or a saved site template, plus the project's name.
Team projects autosave about once a minute while you work (Save → Turn autosave off to stop it in a browser);
a run of autosaves keeps one saved version every half hour, so the history isn't filled with them.

**Working together.** Open the same team project at the same time and you work on it together, live, in the
Consultation and Present editor. Everyone who has it open shows as a round face in the top bar (hover for what
they're on; click to go there). What each person has selected is outlined in their colour, with their name, in
the block list and in the preview, and their pointer moves over the preview and the story map (it follows what
it's over, so it lands in the right place on any screen). If they're on a part of the page you've scrolled away
from, a name tag waits at the top or bottom edge: click it to go there. When they move off the preview, their
pointer stays where it was, faded. **Right-click** the preview or the story map to leave a **shout-out** there:
a short message pinned to that spot for the others. Choose whether it **fades on its own** (5 seconds to 2 minutes)
or **stays until seen**. Or send a **stamp** instead of words: thumbs up, thumbs down, a smiley face, a heart or a
question mark. A message that stays shows a Seen button to everyone else, the writer sees who has pressed it and can
remove it, and people who open the project later still see it, for up to a week. Anyone can **reply** to it, in words
or a stamp; a reply brings it back for everyone, so each person presses Seen again once they've read it. A shout-out that's off
screen, on another page or on another tab waits in a list over the preview; click Show to go to it. In words you're
editing, right-click still gives the browser's menu (for spelling), and Shift + right-click always does.
The panel says when someone else is
working on the same section. Each person's changes reach everyone else within a moment; your screen holds back
while you're typing in a box or dragging, so nothing jumps under you. Undo takes back only your own changes.
Only one page saves the shared project (whoever opened it first), so the version history isn't filled by
everyone at once. If the connection drops, keep working: the changes go out when it's back.
When two saves cross (someone saved while you were offline, or in Place), they're **combined**: what only one of
you changed is kept from each, without asking. Only where you both changed the same thing does Save ask whose to
keep there (an autosave stops and says so instead). Pictures are stored once, apart from the project, so saving
and opening are quicker and the same picture in two projects is only kept once.

Text sections (and the intro text of cards, facts, timelines, galleries and the like) have a **Text width**:
readable (about 760px, the default), wide (about 1000px), the full width of the site, or edge to edge.

Click a button in the preview (in the hero, any section, a Buttons section or a pricing card) for its toolbar: filled, outline or link; its colour; **Text** for the colour of its
words (Automatic picks one that reads on the button, or choose white, black, a brand colour or any colour); the
corners; and where it goes. Canvas and grid buttons have the same choices in the layer's settings.

Pictures in image, image-and-text, split, full-width image, canvas and grid sections can **open full screen when
clicked** (the switch under the picture): visitors can zoom in by clicking, scrolling or pinching, drag around a
plan or drawing, read the caption, and close with Esc or ×. In the editor's preview, the “Opens full screen” tag
on the picture opens it, since a click there selects things.

The **Full-width image** block (Pictures and media) is a banner picture right across the page: short, medium, tall,
the whole screen or the picture's own shape; a focus point for what stays in view when it's cropped; an optional
taller picture for phones; edge to edge or with a margin; a slow zoom or parallax; and, if it has a heading, text or a
button, those sit over the picture on an adjustable shade (bottom left, bottom centre, middle or top left).

The **Grid layout** block (Layout in Add a block) is the canvas on a grid, like Squarespace's Fluid Engine: set the
columns, rows, square or fixed-height cells and the space between; the cells show in the preview and layers snap to
whole cells as they're dragged, resized or moved with the arrow keys (Alt places freely). Any canvas can switch to
a grid and back in its Layout setting.
A grid has a **separate phone layout** as standard: it starts as the layers stacked full width in reading order
(words smaller), on its own columns and rows, and is arranged independently of the desktop one. Choose Desktop or
Phone at the top of the Canvas settings (the preview switches to that screen too), or with the preview on Both
just drag in either frame: clicking a layer in the phone frame arranges the phone layout. The phone grid grows a
row when you drag to its bottom; Start the phone layout again restacks it. Turn Separate phone layout off to show
the desktop layout scaled down instead.

The settings panel opens with every section closed each time you select something (a block, scene, marker or
tab), so it's a short list of headings; what you open stays open while you work on that thing.

## One look

Every product follows the style Place set: white ground, thin warm-grey rules, square corners, black primary actions, blue for selection, sentence case and Plus Jakarta Sans. The product switcher is a row of underlined text tabs. The consultation editor gets this look from `public/shared/allto-editor.css`, which re-points its design tokens (the editor's code is untouched) and fixes it to the light theme.

## The allto intro

The allto intro animation (`public/shared/allto-intro.gif`) opens the whole process: it plays once per browser session on the allto home page (`Allto.playIntro()`; skip with a click or Esc; off with reduced motion). It no longer plays inside the consultation editor. Published consultation sites keep their own copy so the public still sees it, and Present's exports will open with it too.

Type is Plus Jakarta Sans across allto (`public/shared/allto.css`). Published consultation sites keep their own per-project font setting, which is client branding.

## Run it

```bash
npm install
```

```bash
echo "VITE_MAPBOX_TOKEN=pk.your-public-token" > .env.local
```

```bash
npm run dev
```

Open http://localhost:5173/. The consultation editor still takes its own Mapbox token under Settings, because that token is written into the sites it publishes.

The example site in `public/examples/` keeps its Mapbox token out of git as `__MAPBOX_TOKEN__`; the build (and dev server) fills in `VITE_MAPBOX_TOKEN`.

`npm run build` writes the whole site to `dist/`. On push to `main`, `.github/workflows/pages.yml` deploys it to GitHub Pages: set **Settings → Pages → Source: GitHub Actions** and add the repository variable `VITE_MAPBOX_TOKEN`.

## Consultation sites: responses, analytics, domains

- **Responses to SharePoint** (Settings): one Power Automate submit flow and one read flow for the whole site. Every response (feedback pins, votes, scene questions, co-design and poll choices) carries `type` and `site` columns, so one flow can file each into its SharePoint list; the read flow returns the rows and the site keeps the ones it needs. "Copy the request schema" gives the trigger's JSON schema. A flow set on a feature still takes priority.
- **Analytics** (Settings): a Google Analytics 4 measurement ID. GA loads only after a visitor accepts the cookie notice (shown whenever GA is set), with consent mode and ads storage off, and records `scene_view`, `feedback_submit`, `feedback_vote`, `question_submit` and `codesign_submit`.
- **Domain and email** (Settings): the Google Workspace records for a consultation domain (verification, MX, SPF, DKIM, DMARC), to copy or download as a zone file for Cloudflare's DNS import.

## Consultation sites: pages and blocks

With pages on (Consultation > Pages), a site can have **pages** besides the home page, each with its own blocks, listed in the menu and opened at `#/slug` in the same published file (the back button works). The **map story** (the narrative) can be switched off for a site of ordinary pages. Blocks: text, image and text, key facts, cards, timeline, quote, call to action, **map** (a scene's view live on the published site, full width or beside text), **questions and answers**, **documents**, **gallery**, **video** (YouTube, Vimeo or a file), **events** (with add to calendar) and **contacts**. The **header** takes a second logo and an always-solid style; the **footer** has about, contact, links, logos and "Made with allto".


**Fonts and animation (Style tab).** Upload a client's own font files (WOFF2, WOFF, TTF or OTF; after ticking that
there is a web licence) and pick them for headings or body text; they travel inside the published site. Choose an
animation for the pages (fade, fade up, slide, zoom, soft focus), with cards and lists one after
another, image wipes, counting key numbers and a slower-moving hero picture. Each block can choose its own. Nothing
moves for visitors who have asked their device for less motion.
The allto loading animation can be switched off per site (Style tab, Animation).

**Pages tab sidebar.** Four tabs: **Blocks** (the page being edited: its hero or title, its blocks and Add a block),
**Pages** (Use pages, site templates, the pages and news posts), **Site** (header and menu, footer, announcement bar,
pop-up, map story, page not found, search and links, Labs) and **Publish** (publishing, visitors, client comments,
history and site check, with the number of things to fix on the tab). Choosing something in the preview or from Site
check opens the tab it is on, and the last tab is remembered. The Map tab's Scenes, Markers, Zones, Lines, Props and
Images tabs carry icons too.

**Font weights (Style tab, Fonts).** Heading and body text weights list every weight the chosen font has, from Thin
(100) to Black (900): Google fonts load just the weights in use, uploaded fonts offer the weights uploaded, and Adobe
kit fonts offer all nine (the kit's web project decides which exist). Raleway, Montserrat, Poppins, Open Sans, Lato,
Nunito, Roboto and Rubik are in the font list.

**Footer on chosen pages.** Each page and news post has a Footer on this page switch (the home page's is under Hero),
and Site, Footer lists every page under Show the footer on.

**Map story text panel (Style tab, Colours).** Gives the column of text beside the map in the map story a colour of
its own (brand colours one click away); its text turns white or black to suit, or takes a colour you choose, and its
buttons and dividers follow. Heading and paragraph colours set in Settings, Text styles still win.

**Preview on a phone (On a phone, above the preview).** Shows a QR code for the site's preview address, so the site
can be checked on real phones and tablets. The code opens the page being edited. If there's no preview yet, or the
editor has changes the preview hasn't got, one button publishes or updates it. That uses the same preview address as
Publish, Preview for the client, and never touches the live site. Publishing needs allto on Cloudflare, signed in as an
admin. The QR code is drawn in the browser by qrcode-generator (MIT), kept in `public/shared/qrcode.min.js`.

**Quicker settings.** Clicking a section in the preview shows a small floating bar just above it. The bar holds the
settings changed most: for cards, the layout, columns (or cards in view) and style; the picture side for a split
section; a banner's height; text width, width and spacing (Tight to Extra large) for any section; and its background
colour. **More** opens the section's full settings in the panel. In the panel, short choices are buttons, yes/no
choices are switches, and settings fewer people need are folded under **More options** (cards for now). A fold
stays open while you work in it.

**Fill or fit pictures.** A split section's picture, and card pictures, can **Fill** their space (cropping what
doesn't fit, as before) or **Fit**, showing the whole picture with nothing cropped: right for plans and drawings. A
fitted split picture sits on the section's own background with space around it you can set (0–120px); on phones it
shows at its own shape. Both are in the panel and the floating bar. (Image + text sections never crop, and a banner
set to "The picture's shape" doesn't either.)

**Cards: layouts and set-ups (Cards, Layout).** Every card style now has columns, the space between cards, corner
rounding, a shadow, a hover effect (lift, tilt, zoom the picture), a picture shape (or **Pictures all the same height**, at a height you set, cropping taller or wider pictures from the middle so the cards line up) and text alignment. There are four
new styles: Posters (colour panels set slightly askew, with a small label such as a time and a coloured tag), Words
over the picture, Numbered, and Outlined (fills with the card's colour on hover).

**Carousel (Add a block, Lists; or Cards, Layout, Lay out as a carousel).** Lays out any card style in a row that moves
sideways. You set how many cards are in view (3½ unless you choose otherwise; about one on phones) or a fixed width, and whether the row runs to the screen edge. With dots or a scale, every card can come to the front, and each point on the scale goes to its card. The row moves by swiping, dragging or the
arrows, or by scrolling down the page, where the section pins in place while the cards move across. It shows your place
with dots, a progress bar or a scale of the cards' small labels, and it can move on by itself. On phones a pinned
carousel becomes a swipeable row, and page snapping pauses while a pinned carousel is on screen.

**Cards that open into a page (Cards, Clicking a card).** Each card opens full screen in its own colour, growing out of
where it was clicked. The page has the card's picture or icon, opening words, numbered points and figures (written as
`figure | what it is`, one per line), a link and Next. Back, Esc or the phone's back button closes it, and focus
returns to the card. Bento tiles can open the same way.

**Bento grid (Add a block, Layout).** A grid of tiles: words, a big figure, a figure with a chart (a pie slice, peaks or
bars) or a picture. Each tile has its own width, height and colour, and can open a link or its own full page. There are
ready-made layouts (Showcase, Mosaic, Magazine, Row of figures, Feature and list), which keep your tiles' content. You set
the columns, row height, gaps, rounding, and whether the grid sits in the page column or runs edge to edge. You click
tiles in the small map to edit them. On phones the grid narrows to two columns, then one.

**Divider (Add a block, Layout).** Lines (solid, dashed, dotted, double, fading), a wavy or zigzag line, a row of dots, a
line with a symbol or a word in the middle, and section edges (wave, curve, slant, zigzag, hills) that join one
section's colour to the next. Each takes a colour, thickness, length and alignment.

**Timeline set-ups (Timeline, Set-up; or Add a block, Timeline, vertical).** Besides across the page, a timeline can run
down the page with the line on the left, alternate from side to side, show numbered steps, or show cards along the
line. Markers can be dots, rings, numbers or icons. The line can fill in as the page scrolls, with each stage lighting
up as it's reached. Each stage can be marked Done, Happening now (ringed, with a "We are here" label you can change) or
Still to come, and can have a picture.

**Header design (Pages tab, Site, Header and menu).** For matching a client's own website: quick styles (Classic,
Brand colour, Centred, Minimal, Dark), five layouts (logo left with the menu right, in the middle or beside it; logo
in the middle; logo above the menu), the header's colour (brand colours one click away) and word colour, a hover
colour, the current page underlined, coloured or bold, the edge below (soft line, none, shadow or a line of your own),
the menu's font, size, weight, capitals, letter spacing and spacing, and the menu buttons' style and corners, plus a
button of your own (Contact us, or a link back to the client's site). Phones keep the menu button, in the same colours.

**Page header style (Pages tab, Blocks, Page title and introduction).** On every page but the home page (which has
the hero), Header style sets the top of the page: a background (white, dark, the accent, a custom or brand colour, a
gradient, or a picture darkened or lightened behind the words), its height (compact to full screen, with the words at
the bottom or in the middle), left or centred, and whether the menu bar sits clear over it until you scroll. **Use this
style on every page** copies it to the others, and new pages take the style of the last page.

**Editing on the page (Pages tab).** Select words in a paragraph for the text toolbar: Heading 1 to 4, large,
body or small text, bold, italic, links and lists (stored as plain marks: `#`, `{large}`, `**`, `*`, `- `). Click a
button for its toolbar: filled, outline or link, colour, corners, where it goes, or remove it. A block's tool bar has a
background colour. The **Logo and text** block puts a logo in a third and the words in two thirds.

**Map story and map blocks.** Site, Map story chooses the page the narrative sits at the end of (home by default)
and which scenes it includes; scenes left out can still be used by map blocks. A map block can sit full height beside
its text (60%, 80% or full screen, map 40 to 75% wide) and step through chosen scenes with arrows: each step shows the
scene's words and moves the live map to its view and layers. Or choose a scrolling layout: the map stays pinned
while each scene's words scroll past, and the map moves as each reaches the middle of the screen (on phones the map
pins to the top and the words pass beneath as cards). Map blocks show what the story shows on each scene: lines with
their labels, text placed on the map, masterplan blocks, drawings laid on the map, 3D buildings, props and models.

**Brand colours (Style tab).** Add the client's palette with names; each colour is offered by the colour pickers and
by the page preview's toolbars for buttons and section backgrounds.

**More blocks and block settings.** Before and after: two pictures of the same view with a handle to drag (or arrow
keys) between them, labels and a choice of shape. Any block can show on all screens, larger screens only or phones only,
and between dates (by the visitor's own date; its menu link goes with it). The preview marks such blocks with a note.
Each page has its own title and description for the browser tab, bookmarks and history; link previews on social media
use the site's share settings, because the site is one file.

**Register for updates.** A sign-up block (email, and optionally name, postcode and topics) with a consent tick and
a link to the privacy notice. Sign-ups go to the site's SharePoint connection with `type` "register", like every
other response, so the flow's Switch can file them in their own list.

**Site check (Pages tab, Publish).** Lists what to fix before publishing (missing images or links, buttons going
nowhere, a form with nowhere to send, a scrolling map with too few scenes) and suggestions (share image, descriptions,
events that have passed, page weight). Click one to go to it.

**Library and page templates.** Save any block (the bookmark at the top of its settings) or a whole page to the
library and add it to another site from "From the library" or "Add a page". Signed in to allto with team projects
switched on, the library is shared with the team (`/projects/library` on the Worker, `lib/` in project storage; whoever
saved an item, or an admin, can replace or remove it); otherwise it is kept in the browser. "Add a page" also offers
templates: About the proposals, Questions and answers, Get involved, Documents, About the team.

**Publish (Pages tab, Publish).** One click sends the site to Cloudflare Pages through the allto Worker, at
`allto-<site name>.pages.dev` and then the client's own domain (add it in the panel; the panel shows the CNAME record
to set and the domain's status). Each page gets its own address with its own title, description and share image for
link previews. Admins publish; it needs the Worker secret `CF_PAGES_TOKEN` (see `docs/cloudflare.md`).
Pictures go as files of their own (WebP where smaller, with phone-sized copies, loading as they scroll into view),
and the site gets a sitemap, robots.txt and a Page not found page. Pages open at real addresses (`/faq/`); older
`#/faq` links still work.

**Search and links (Pages tab, Site).** Let search engines list the site (sitemap and robots.txt) or ask them to stay
away; a preview of how links look when shared; **redirects** from old addresses (a previous Squarespace or WordPress
site) to the new pages, one per line (`/about-us /about/`, or a page's name, or a full address; `302` for temporary).
Each page can also be hidden from search engines, and shows its own share preview.

**Page not found (Pages tab, Site).** The words and button on the page shown for an address the site doesn't have.

**Visitors (Pages tab, Publish).** Visits and page views over 7, 30 or 90 days, top pages, where visitors came from,
countries and devices, from Cloudflare Web Analytics (cookie-free, so no consent banner for it). Switch it off per
site. Needs the analytics permissions on the publishing token (`docs/cloudflare.md`).

**History (Pages tab, Publish).** What changed since the site was last published (click one to go to it), and the
project's earlier saved versions from team projects (the last 20), any of which can be opened and saved back.

**News (Pages tab, Pages, News).** Write a post: a title, date, summary, picture, tags and author, then any blocks. Each post
has its own page at `/news/<post>/`; a **News posts** block lists the latest (cards or a list, all or by tag) on any
page, and **Add a page → News** makes a page of every post. A post dated in the future shows in lists from that day; a
draft isn't published. Published sites get an RSS feed (`rss.xml`) and the posts in the sitemap.

**Form block.** A contact or enquiry form with any questions: short or long answers, email, phone, postcode, number,
date, a drop-down, one of several choices or tick boxes, each optional or required, with hints. Answers go to the
site's SharePoint connection with type `form`, the form's name and each answer (`answers` as JSON, `text` as lines).
A hidden field and a time check keep out most robots. **Add a page → Contact us** starts a page with one.

**More blocks.** Tabs (arrow keys work), Testimonials (quote, name, role, photo), Logos (grey until hovered, or in
colour, each optionally linked), Buttons (a row of buttons to any page, section or address), Services or prices (cards
with a price, what's included and a button; one can be highlighted), and Embed (a Google Form, calendar, booking page or
any embed code or address; code with scripts runs only on the published site). A whole page pasted in (starting
`<!DOCTYPE` or `<html>`), or code with its own `<style>`, goes in a frame of its own that grows to fit what's inside, so
its styles and the site's can't clash; it shows in the editor's preview too, boxed in so its forms can't send.

**Columns.** Give blocks a width (half, a third, two thirds, a quarter or three quarters) and the ones next to each
other sit side by side until a row adds up to the full width; on phones they stack. Blocks that run edge to edge (full
width image and text, side-by-side maps) stay full width.

**Section backgrounds.** Besides paper, white, dark, accent and a custom colour, a block's background can be a gradient
(two colours, four directions), a picture or a looping MP4 video (muted; the picture shows while it loads and to
people who've asked for less motion), with white text on a darkened picture or black text on a lightened one.

**Drop-down menus.** A page's settings have Sits under: the page then appears in a drop-down under that page in the
menu (hover, keyboard focus or the arrow opens it), and indented below it in the phone menu.

**Footer columns.** In the footer's Links, a line starting with `#` begins another column with that heading, followed
by its links (`label | address`) or plain lines of text. The first column's heading can be renamed.

**Announcement bar (Pages tab, Site).** A strip above the header on every page, with an optional link, in the accent,
dark, white or a custom colour, between two dates if wanted. It scrolls away with the page; visitors can close it and
it stays closed until the message changes.

**Pop-up (Pages tab, Site).** A heading, text, picture and button in a box over the page, after a delay, on scrolling
down, or when someone goes to leave (computers; after 30 seconds on phones), on any page or the home page only. Once
closed it stays away for the visit, a week, 30 days or for good. Escape or the backdrop closes it and the keyboard stays
inside it while open. The preview shows it while its panel is open.

**Shared sections.** Share this section (at the end of a block's settings) lets one block, such as a contact strip or
a call to action, appear on several pages: add a copy from Shared sections under the block buttons. Changing any copy
changes them all; each keeps its own width and menu label. Stop sharing turns a copy back into an ordinary block.

**Text sizes (Style tab).** Heading size and Text size scale every heading and paragraph together, from 80% to 130%,
keeping their proportions and how they shrink on phones.

**Page width and side margins (Style tab).** Page width sets how wide content can get on large screens: Narrow
(960px), Snug, Standard (1180px, the default), Wide, Extra wide, Widest (1600px) or Edge to edge. Side margins (16 to
160px, default 48px) set the space at the left and right of every section, the hero, the footer and the header. A header
lined up with the content, full-width halves and columns follow both. Phones keep their 20px margins.

**Adding blocks.** The Add a block picker groups blocks under Words, Pictures and media, Lists, Map and forms, and
Layout, each with its icon, and has a Find box (Enter adds the first match). A new block goes after the selected block,
or at the end of the page when none is selected.

**Site templates (Pages tab, Pages, Website).** Start a whole site from a template: Consultation, Company website (About,
Services, News, Contact), Event, or Blank. It replaces the pages, news posts, header, footer and blocks; the map story's
scenes and the settings stay. Save the current site as a template for the team (shared like the library, or kept in the
browser); its pages, sections and settings come with it, with fresh ids each time it's used.

**Duplicate site (Pages tab, Pages, Website).** Copies the whole project under a new name with its own site address, so
publishing the copy never touches the original. Signed in with team projects on, the copy is saved as a new project.

**Password pages.** A page's settings have Needs a password. The published site asks for it before showing that page
The page's words are only sent once the password is right: a
small Cloudflare script on the site checks it against a scrambled (salted SHA-256) copy and remembers the visitor for
30 days. Changing the password asks everyone again. Locked pages stay out of the sitemap and search engines. It's a
light gate for a members' area or a draft for a client, not a vault: anyone with the password can share it.

**Password for the whole site (Pages tab, Publish).** Lock the site until it goes public: every address (the home page,
every page, the pictures, the preview and its comments) asks for one password first, and search engines are kept out
(no sitemap, robots.txt says keep away). Visitors who enter it aren't asked again on that device for 30 days. It takes
effect from the next publish, preview or scheduled publish; to go public, switch it off and publish again. The panel
says when the live site is still locked, or still open, compared with the setting. Page passwords still apply on top.

**Ready to go public, security and Domain DNS (Pages tab, Publish).** A checklist shows what's left before launch
(site check, unpublished changes, site password, search engines, privacy notice, domain and HTTPS, bare and www, DNSSEC,
Always Use HTTPS, TLS 1.2, email records). Every published page carries security headers (HTTPS only, no framing by
other sites unless allowed, no camera or microphone, insecure links upgraded). Admins can manage the DNS of domains in
allto's Cloudflare account from the panel: add, change and remove A, AAAA, CNAME, TXT (SPF, DKIM, DMARC), MX and CAA
records; connect the site to the bare domain and www in one click; set up Google Workspace email; add a DKIM key; lock
down email for a domain that sends none; switch on DNSSEC, Always Use HTTPS and TLS 1.2. Changes are logged. Setting up
the token's DNS permissions: docs/cloudflare.md, Domain DNS.

**Webhooks kept private (Pages tab, Publish).** Form and flow addresses (Power Automate, Zapier, Make, Apps Script…)
are never published: the site calls its own `/__allto/hook/…` address, and the real ones are encrypted variables on
the site's Cloudflare project. Publish, Security lists the ones found (docs/cloudflare.md).

**Preview for comments (Pages tab, Publish).** Publish a preview to `preview.allto-<site>.pages.dev` without
touching the live site. A Comments button on the preview lets a client click any section and leave a comment with their
name; a numbered pin marks the section. Client comments (Pages tab, Publish) lists them: Show goes to the section in the
editor, Resolve removes it from the preview too. The preview isn't listed by search engines.

**Publish later (Pages tab, Publish).** Choose a date and time: the site as it is now is built and kept, and the
allto Worker publishes it then (it checks every 10 minutes). Keep editing meanwhile; changes made after scheduling wait
for the next publish. Cancel any time. If it fails the panel says why.

**Artwork block (SVG and Lottie).** Import an SVG from Illustrator (Export As, SVG, Object IDs: Layer Names) and it
goes into the page as live artwork, not a flat picture: scripts, event handlers, outside links and SMIL are stripped,
ids and classes are made unique to it, and each colour in it is listed so it can be swapped for a brand colour.
Illustrator's layer names come through for Motion. Or import a Lottie animation (a Bodymovin .json from After Effects,
or a .json or .lottie from LottieFiles; pictures inside a .lottie are kept) and choose how it plays: once in view, once
as the page opens, on a loop with a pause button, on hover (backwards when the pointer leaves), on click, or scrubbed by
scrolling. Published sites carry lottie-web themselves (`/js/`, MIT licence; `public/shared/lottie_svg.min.js`) and
each animation as its own file under `/anim/`, loaded only by pages that have one.

**Motion (any block's settings).** Interactions in the manner of Figma prototyping: when (scrolls into view, the page
opens, while scrolling, hover, click), what moves (the section, heading, text, picture, buttons, each card or item in
turn, the artwork, each SVG layer in turn or one named layer) and what it does (animate in from a move, scale, rotation,
opacity and blur; animate to them on hover or click and back; move as it scrolls past, for parallax; draw an SVG's lines
on, then fade its fills in; float, pulse, sway or spin). Easing is Figma's: ease out, in and out, in, linear, the
gentle, quick, bouncy and slow springs (exported as CSS `linear()` curves) or a custom curve, with duration, delay and
stagger. Presets start the common ones. The preview plays them. Looping forever adds a pause button, and Site check
flags loops faster than three a second.

**Page transitions and Smart Animate (Style tab, Animation).** Dissolve, Smart Animate, slide in, push or zoom between
pages, with any easing, using the browser's View Transitions (Chrome, Edge and Safari; others change page as before).
Push and slide go back the other way. Give a part the same Smart Animate name on two pages and it glides from one place
and size to the other. People who ask their device for less motion get none of it.

**Timeline (Motion, Do: Timeline (keyframes)).** An After Effects-style keyframe timeline on any interaction. It has
tracks for Move, Scale, Rotate, Opacity and Blur. Add a keyframe with + at the playhead, drag keyframes along the track,
and click one to type its exact time and value and choose the easing to the next keyframe (eases or springs).
Drag the playhead to scrub the preview, or press play. It can repeat a set number of times or forever (with a
pause button), and back and forth. A track with a single keyframe holds that value. The timeline plays with the
browser's own animation engine, so the published page loads no extra script.

**Canvas (free layout) block.** A section where text, pictures, shapes, buttons and SVGs sit anywhere, as on an
Illustrator artboard. The artboard is 1200 wide and can sit lined up with the page or run edge to edge. In the preview:
- drag a layer to move it; it snaps to the edges and middles of the artboard and of other layers, and Alt turns
  snapping off;
- drag the corner handles to resize, and hold Shift to keep the shape;
- double-click words to change them;
- arrow keys nudge (Shift for 10px), Delete removes, and Escape lets go.

The panel lists the layers (top first) to reorder, duplicate or delete. It also sets exact position, size, rotation,
colours and links. Text sizes scale with the artboard. On phones the layers stack in reading order by default; turn
on Own phone layout to arrange a separate 390-wide phone artboard. You can also hide layers on phones. Motion can
target each layer, or play them one by one. Site check flags an empty canvas, a picture layer without a picture, a
picture without a description, and text that would shrink below 12px on phones.

**Labs (Pages tab, Site, Labs).** Ten experimental extras, each off until switched on there. With a lab off its options
are hidden and anything already set with it is left out of the published site. People who ask their device for less
motion get a still version, and so do browsers without the feature.
- **Scroll timelines.** Motion, When: While scrolling. Play an interaction as the part comes in, while it passes or as
  it leaves, or pin the section in place for 1 to 6 screens while scrolling plays it, with optional smoothing.
- **Shape morph.** Artwork block (SVG): Labs, import a second SVG, then Motion, Do: Morph. Shapes flow into the
  matching shape of the second SVG in order, with their colours; spare shapes fade in or out. Shapes with holes are
  morphed as their outline.
- **Text effects.** Motion, Do: Split (letters, words or lines arrive one by one), Scramble or Typewriter. A block's
  Labs settings fill its heading with a gradient or a picture. Canvas text layers can run along a curve (one line).
  Add a **Marquee** block for scrolling words, with a pause button.
- **Variable font motion.** Weight and Width tracks on timelines, and Google fonts load their full weight and width
  ranges. Width needs a font with a width axis (Roboto Flex, Anybody, Bricolage Grotesque and others are listed under
  Variable).
- **Spotlight reveal.** Before and after block, Style: Spotlight. A circle follows the pointer or finger and shows the
  after picture, with a Show all button.
- **Depth and tilt.** Canvas layers get a Depth, so they shift with the pointer (or a phone's tilt, on Android) like
  a pop-up book. Motion, When: Hover, Do: Tilt turns cards and pictures in 3D with a glare.
- **Magnetic buttons and cursor.** Motion, Do: Magnetic pulls a part towards the pointer. A custom cursor (ring, dot,
  inverting or your own picture) grows over links. Mouse and trackpad only; touch screens keep the normal behaviour.
- **Blend modes and masks.** Canvas layers take a blend mode (multiply, screen, overlay and others, mixing with the
  layers beneath on that canvas), an opacity, and a shape mask or your own SVG as the mask.
- **Shader backgrounds.** Background: Moving gradient (a WebGL mesh or waves in the brand colours, paused when off
  screen), film grain on any block, and duotone or halftone for pictures. Without WebGL it is a still gradient.
- **Glass and blur.** A frosted or fading header, frosted canvas shapes, and a blur that grows towards a section's
  edge.

Site check flags a marquee with no words, a picture fill without a picture, and settings left from a lab that has been
switched off; accessibility tips cover filled headings and a hidden cursor.

**Accessibility (Site check).** Adds checks marked as accessibility: text and white-on-accent colour contrast against
the 4.5:1 minimum (also for gradients, lightly darkened pictures behind words and an accent announcement bar), buttons
that only say "Read more" or "Click here", headings in the text that skip a level, lists of cards without a heading,
form questions without wording, embeds without a heading or caption, and pictures (pop-up, news posts) without a
description. Click one to go to it.

**Images.** Every image button opens a chooser: upload from your computer, reuse a picture already in the site, or
pick from the team's images (bookmark a picture to add it).

**Header (Pages tab, Header and menu).** The logo sits in the header bar, or flush to the top edge hanging over
the hero (shrinking into the bar on scroll). Set its height, the space above, below and at the sides, and full width or
lined up with the page content. As the page scrolls the header stays put, hides going down and comes back going
up, or scrolls away; an optional back to top button is styled by clicking it in the preview. Over a dark hero a see-through logo is shown in white; a logo with its own background
(a solid badge) is kept as it is, or choose either. The hero video takes an MP4 address or a Vimeo or YouTube link.

## The place appraisal brief

Place's **Place Diagnostic** (`ultrahand/src/placediag.ts`) walks through Aspire, the services taking part, the evidence, figures, each service's input, what we heard and prompts. The services (Planning, Sustainability and ESG, Economics, Landscape & Townscape, Heritage and Townscape, Strategic Communications, Landscape & Design, plus any added) can be switched on and off, renamed and given a lead; each draws its evidence from the analysis (`ultrahand/src/appraisal.ts`).

- **For InDesign:** a zip with the brief in Word, every paragraph in a named style (Kicker, Heading 1, Lead, Body, Note, Caption, Team input, Placeholder…) to map onto the template, the figures as full-size files and the axonometric as SVG (`ultrahand/src/briefing.ts`).
- **For Present:** the same sections as scenes, with the designations each service looks at on the map (`ultrahand/src/present.ts`), handed over in `present:project:incoming`.

## Place: what it does now

- **Red line or quick box**, study area (around, walk, drawn, box), planning designations, transport and everyday places
- **Views:** plan, 3D, axonometric (cut-out model, buildings grow from the site), atlas (every building on a numbered grid), eye level (first person: drag to look, W/S to walk)
- **Massing:** draw proposed blocks with a use and storeys; live floor area by use, homes, density, plot ratio and coverage, with stated assumptions; in every view and export
- **LIDAR (Environment Agency, 1 m):** measured building heights, ground levels in metres AOD, true-scale site sections, 1 m contours
- **Walking reach from a point:** click a spot; 5 / 10 / 15 minutes spread along the streets; toggle bands and set colours in the key
- **Public transport access:** stations and stops by walking time along the streets
- **Surface water flood risk:** the EA national assessment as a layer, and the share of the red line at each risk level
- **People and place:** Census 2021 (population, density, age, homes, tenure, cars, travel to work) and deprivation (IMD 2019) for the surrounding neighbourhoods, with a map layer
- **Townscape:** coverage, estimated plot ratio and floor area, storeys, height bands, grain, street density
- **Building passport**, selection with a leader line, sun and shadow, **sun study sheet** (21 March, June, December at 9, 12, 15) with a sun-path diagram
- **Drawings:** axonometric, atlas sheet, plan and sun study (SVG); site section (SVG); CAD plan (DXF on British National Grid); 3D model (OBJ)
- **Land Registry parcels** (INSPIRE index polygons) as a layer, through the allto Worker
- **Planning and market from Landstack** (once connected, see [docs/cloudflare.md](docs/cloudflare.md)): planning history, policy, constraints, connectivity, people, market, energy, biodiversity baseline and ownership for the red line
- **Ask about this site:** a Copilot Studio agent with the site already in hand. Setup: [docs/agent](docs/agent/README.md); Worker: [workers/agent-token](workers/agent-token)

Open data used: OpenStreetMap (via Mapbox), planning.data.gov.uk, Environment Agency LIDAR and surface water (OGL), ONS and Nomis (Census 2021, OGL), MHCLG English Indices of Deprivation 2019 (OGL), HM Land Registry INSPIRE Index Polygons.

## Layout

```
index.html, home/          allto home: current project + products
present/                   allto: Present (starter)
ultrahand/                 allto: Place (Vite + TypeScript, Mapbox GL v3)
lib/                       typed window.Allto, static red-line map, shared page styles
public/shared/             allto.js, allto.css, consultation-bridge.js, logos (served as-is)
public/consultation/       the consultation editor (single file, served as-is)
public/examples/           a published consultation site (Thompson's Yard)
workers/agent-token/       Cloudflare Worker: Direct Line tokens for the site agent
docs/agent/                setting up the Copilot Studio site agent
```

## Next steps

1. **Projects on a server.** Move `allto:project`, the editor's project JSON and Place's settings to a shared backend (e.g. Supabase) with sign-in, so a project follows the team rather than the browser.
2. **Analysis as blocks.** Place's axonometric, atlas sheet, building passport and constraints summary become blocks the Consultation editor can place in scenes, and Present can place on slides, all live from the project's site model.
3. **Present proper.** Slides from consultation scenes (camera, layers, words), Place drawings, presenter view, PDF and PowerPoint export.
4. **One editor shell.** Bring Place's panels into the editor's left / right panel layout and its light and dark themes, so all three feel like modes of one editor.
5. **One Mapbox token** served from the backend for every product, instead of one per product.
