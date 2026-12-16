# XRCare AI

Frontend for the XRCare AI site, a Jekyll site styled with Sass only. It matches the layout and look of [xrcare.ai](https://xrcare.ai). The backend is [xrcare-backend](https://github.com/XRCare-AI/xrcare-backend), using the same split as the Open Coding Society [pages](https://github.com/Open-Coding-Society/pages) (frontend) and [flask](https://github.com/Open-Coding-Society/flask) (backend) repos.

**The site works on its own.** Every page's content (wording, menu, sections, images) lives in this repo, in `_data/`, and is built into the pages, so the deployed site needs no server. Only the parts that use the backend's database need it: log in / sign up, the first-login survey, My Hub, Preferences, the inbox and newsletters, the articles and the contact form. Without the backend those show "The XRCare server has not been connected to this site yet." and everything else works.

To change what the site says, edit `_data/`:
- `_data/site.yml`: site-wide wording and links (header, footer, log in / sign up, survey screens, My Hub, 404)
- `_data/nav.yml`: the menu
- `_data/pages/<page>.yml`: a page's sections, in order (`home`, `product`, `about-us`, `contact`, `explore`)

## Run locally

Run the frontend and backend in two terminal windows from the Xcare workspace. The backend is optional for public pages;
login, sign-up, My Hub, survey answers, articles, contact submissions and the chatbot need it.

**Terminal 1 — API**
```bash
cd backend
make
```
The first run creates `.venv` and installs the Python requirements. The API serves at <http://localhost:8620>.

**Terminal 2 — website**
```bash
cd frontend
make
```
The first run installs the Ruby gems; Jekyll serves the site at <http://localhost:4100>.

Open <http://localhost:4100> in your browser. To stop either process, press `Ctrl+C` if it is running in the foreground,
or run `make stop` in that component's directory. To build the static site without starting a server, run `make build`
from `frontend/`.

You need Python 3, Ruby, Bundler, and GNU Make. `make` is the command that reads each component's Makefile and runs
its default target (`serve`); the frontend and API each have their own Makefile.

## Pages
| Address | Page | Content from |
| --- | --- | --- |
| `/` | Home: just the hero (name and slogan over the photo reel, buttons to the main pages), one screen, no footer | `_data/pages/home.yml` |
| `/product/` | Product: the Nurse Co-Pilot, the co-pilot graphic, the XRCare Features loop, pillars, care settings, get started | `_data/pages/product.yml` |
| `/about-us/` | About Us: heading, team honeycomb (filters, profile dialog with full bios), Vision/Mission, founder's quote, contact form | `_data/pages/about-us.yml` |
| `/contact/` | Contact (the Contact Us button, top right): "Ready to Transform Your Care Team?", contact details and the contact form (also at the end of About Us) | `_data/pages/contact.yml`; form: `/api/contact` |
| `/explore/` | Explore hub: Clinical Teams, Care Team Training, Pharmacy and the Articles (search + category filter), with a sticky row of links | `_data/pages/explore.yml`; articles: `GET /api/articles` |
| `/articles/post/?slug=<slug>` | One article | `GET /api/articles/<slug>` |
| `/login/` | Log in; the first log in goes on to `/welcome/`, later ones to `/account/` | `POST /api/authenticate` |
| `/signup/` | Create an account | `POST /api/user` |
| `/welcome/` | First-login survey | questions: `GET /api/survey`; answers: `PUT /api/user/survey` |
| `/account/` | My Hub: recommendation, survey answers (pop-up), editable account details, links into the site | `GET /api/id`, `GET /api/survey`, `PUT /api/user` |
| `/account/preferences/` | Preferences (account menu, top right): theme presets, my themes, create with AI, colors, font, text size, button style, live preview; language; text-to-speech; head-tracking cursor. Laid out like Open Coding Society's dashboard Preferences tab | `GET /api/id`, `PUT`/`DELETE /api/user/preferences`, `POST /api/user/preferences/ai-theme` |
| `/inbox/` | Inbox (account menu, top right): newsletters sent to every member, Inbox / Archived tabs, the chosen one (`?id=<id>`) open beside the list; mark unread, archive, mark all read. Opening one, following a link in it and reading to its end are tracked | `GET`/`PUT /api/inbox`, `GET`/`PUT /api/inbox/<id>`, `POST /api/inbox/<id>/events` |
| `/inbox/newsletters/` | Newsletters (admins; "Write a newsletter" on the Inbox): write one or start from an article, live preview, save, send to all members, delete; each one's stats (open rate, views, clicks, read to the end, pop-up, one row per member, links clicked, views per day) | `/api/newsletters`, `/api/newsletters/<id>/send`, `/api/newsletters/<id>/stats` |
| `/for-clinicalteams/`, `/care-team-training/`, `/articles/` | Old addresses: redirect to their part of `/explore/` (keeping `?category=` etc.) | |
| anything else | 404 Page Not Found (`404.html`) | `_data/site.yml` (`not_found`) |

## Structure
- `_data/`: all of the site's content (see above). `_layouts/default.html` builds it into every page as JSON (`#site-data`, and `#page-data` for the page named by `data_page`).
- `_layouts/default.html`: page shell (fonts, header, slide-out menu, footer, scripts). Front matter: `data_page`, `body_class` (`is-flow` = dark page), `header` (`transparent` turns to glass when scrolled; `solid`), `footer` (`contact` adds the contact form; `none`).
- `_layouts/auth.html`: Log in (form card only) and Sign up (`auth_panel: true` adds the brand panel on the left).
- `_layouts/redirect.html`: sends an old address to its new one.
- `_includes/`: top menu bar (logo, links, Log in / Get Started, or the account chip that opens My Hub), phone/tablet slide-out menu, footer (plus the contact panel on Contact).
- `images/`: every image on the site (`_data/` and the backend's articles name them by path).
- `videos/hero-reel.mp4` (+ `.jpg` poster): the home page's background video, made from the photos in `images/` by `tools/make-hero-reel.py` (not published).
- `js/api/config.js`: backend address (`pythonURI`) and the `apiRequest` helper (same as OCS pages). Set `deployedPythonURI` once the backend is hosted.
- `js/site.js`: reads the built-in content (`getSite()`, `getPage()`), plus helpers (element builder, safe HTML for bios and articles, dates, base path).
- `js/main.js`: fills the header, menu, footer and any `data-site-*` element from `_data/site.yml` (an element keeps its own text if a key is missing), and runs the slide-out menu.
- `js/account.js`: who is logged in (`GET /api/id`), log out, where to go after logging in, and turning "Get Started" links into "My Hub" for logged-in users.
- `js/page.js`: draws a page's sections by `layout` (`spotlight`, `copilot`, `capabilities`, `pillars`, `audiences`, `cta`, `pagehead`, `subnav`, `audience`, `articles`, `about_hero`, `about`, `team`) and fades them in.
- `js/about.js`: the About Us heading and intro (`about_hero`) and team honeycomb (`team`) layouts.
- `js/article.js`: one article with Previous/Next Post and Share.
- `js/hub.js`: My Hub.
- `js/theme.js`: applies the logged-in user's preferences on every page (a plain script in `<head>`, so the look is in place before the page paints). A theme is painted by copying `main.css` with the user's colors and font in place of the site's navy, white and cyan, and switching the original off; the site's own look leaves `main.css` untouched. Text size scales the page from 17px; language uses Google Translate; Alt+Shift+S reads selected text aloud. The backend holds the preferences; `localStorage` only keeps the logged-in user's copy so the next page paints straight away, and `js/main.js` corrects it from `GET /api/id`. Keep its lists (fonts, button styles, languages) in step with the backend's `model/preferences.py`.
- `js/preferences.js`: the Preferences page. `js/head-tracking.js`: the webcam head-tracking pointer (MediaPipe, loaded only when turned on).
- `js/inbox-notify.js`: every page, for a logged-in member: the unread count on the account chip, account menu, slide-out menu and My Hub's Inbox link (`[data-inbox-badge]`), and the "New in your inbox" pop-up (bottom left) when a newsletter has arrived. The backend remembers each pop-up, so it appears once; Read now / Later / close are reported for the newsletter's stats. Nothing appears when logged out or with no backend.
- `js/inbox.js`: the Inbox page. `js/newsletters.js`: the admins' Newsletters page. Wording for both in `_data/site.yml` (`inbox`, `newsletters`); styles in `_sass/pages/_inbox.scss`. The composer turns blank lines into paragraphs (`textToHTML()` in `js/site.js`); newsletters are shown through the same `safeHTML()` as articles.
- `js/contact.js`: builds the contact form from `/api/contact/form` and sends it to `/api/contact`.
- `js/ai-keys.js`: the AI keys tab on the Preferences page. Logged-in users save or remove their own Gemini/Groq key (`/api/user/ai-keys`); the backend checks and encrypts it and only ever says whether a key is saved. Styles in `_sass/components/_ai-keys.scss`.
- `js/chatbot.js`: the public chat bubble on every page. Gets its wording from `GET /api/chat` and answers from `POST /api/chat`; it only appears when the backend is running and has an AI key. Styles in `_sass/components/_chatbot.scss` (all inside `.chatbot`, built from the tokens, no gradients).
- `js/effects.js`: the moving network drawn behind the sign up panel.
- `js/auth.js`, `js/login.js`, `js/signup.js`: log in and sign up forms (show/hide password, strength meter).
- `js/survey.js`: the first-login survey, one question per screen (letter keys pick answers).
- `assets/css/main.scss`: the only stylesheet. Jekyll compiles it with the partials in `_sass/`:
  - `abstracts/`: tokens (colors, fonts, breakpoints) and mixins
  - `base/`: reset, typography, container
  - `layout/`: header, slide-out menu, footer and contact panel
  - `components/`: pill buttons, contact form, chat bubble
  - `pages/`: home and shared page styles, flow (Explore, Contact, an article, 404), about (About Us), hub, trainings, inbox (Inbox, pop-up, unread badges, Newsletters), preferences, log in / sign up, survey

## Deploying
`.github/workflows/jekyll-gh-pages.yml` builds and publishes the site to GitHub Pages on every push to `main`, passing the Pages path (`/xrcare-frontend`) as `--baseurl` so every link, stylesheet, script and image works there; locally `baseurl` stays `""`. Once the backend is hosted, set `deployedPythonURI` in `js/api/config.js` and add the frontend's address to the backend's CORS list (`ALLOWED_ORIGINS` in its `.env`).

## UI/UX review

Navigation, feature readability, and the Explore article collection follow
[issue #1](https://github.com/XRCare-AI/xrcare-frontend/issues/1) and
[issue #3](https://github.com/XRCare-AI/xrcare-frontend/issues/3).
The website shown in the feedback is the xrcare.ai reference described above;
its current implementation is this Jekyll frontend.

Account and personalization work is tracked separately in
[issue #2](https://github.com/XRCare-AI/xrcare-frontend/issues/2): the purpose, role,
work setting, goals, XR experience, and team-size fields are defined in the backend's
`model/survey.py`. Keep the survey skippable, allow answers to be edited from
My Hub, and verify that saved answers affect the recommended destination.
The related API contracts are `GET /api/survey`, `PUT /api/user/survey`, and
`GET /api/id`. Public browsing and contact access do not require sign-in.

Article search uses the backend's full-text search, category, author, and
archive filters. The URL preserves these filters and sort order; article
breadcrumbs return to that collection. Loading, empty, unavailable, and missing
article states stay inside the page, with recovery links or retry controls.
