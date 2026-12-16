import { getSite, siteURL, el, formatDate } from './site.js';
import { apiRequest } from './api/config.js';
import { currentUser, showAccount } from './account.js';
import { inboxSummary, setUnread } from './inbox-notify.js';

// My Hub (/account/): greeting, the page we recommend from the survey, the survey answers, links into the site
// (the ones that fit the user's answers first) and account details. Logged-out visitors go to Log in.
document.addEventListener("DOMContentLoaded", async () => {
    const [user, site] = await Promise.all([currentUser(), getSite()]);
    if (!user) {
        location.replace(siteURL("/login/") + "?next=" + encodeURIComponent(location.pathname));
        return;
    }
    const s = site.settings;
    const hub = s.hub || {};
    // The survey's questions (for labelling the user's answers) come from the backend that stores them
    const survey = { questions: await apiRequest("/api/survey").catch(() => []) };
    const answers = user.survey || {};
    const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
    const icon = cls => el("i", { class: cls, "aria-hidden": "true" });
    const firstName = user.name.trim().split(/\s+/)[0];

    document.querySelector("[data-hub-greeting]").textContent = fill(hub.greeting, { name: firstName });
    if (user.created_at) {
        const date = formatDate(user.created_at.slice(0, 10)).long;
        document.querySelector("[data-hub-since]").textContent = fill(hub.member_since, { date });
    }

    // Top row: the recommended page (from the chosen purpose) and "Update my answers", which opens the pop-up.
    // Before the survey is taken the row stays empty (and hidden); the survey link is in "Your XRCare journey".
    const actions = document.querySelector("[data-hub-actions]");
    const purposeQuestion = survey.questions.find(q => q.id === "purpose");
    const purpose = purposeQuestion?.options.find(o => o.id === answers.purpose);
    if (!user.needs_survey) {
        if (purpose?.recommend) {
            actions.append(el("div", { class: "hub-recommend" },
                el("span", { class: "hub-recommend__kicker" }, hub.recommended),
                el("a", { class: "hub-recommend__link", href: siteURL(purpose.recommend.url) },
                    purpose.icon ? icon(purpose.icon) : null, el("span", {}, purpose.recommend.label), icon("fa-solid fa-arrow-right"))));
        }
        const open = el("button", { type: "button", class: "pill-button pill-button--ghost hub__answers-button" },
            icon("fa-solid fa-sliders"), hub.answers_button);
        actions.append(open);

        const dialog = document.querySelector("[data-hub-dialog]");
        document.querySelector("[data-hub-answers]").append(el("dl", { class: "hub-answers" }, ...survey.questions.flatMap(q => {
            const ids = [].concat(answers[q.id] || []);
            const chosen = q.options.filter(o => ids.includes(o.id));
            if (!chosen.length) return [];
            return [el("div", { class: "hub-answers__row" },
                el("dt", {}, q.title),
                el("dd", {}, ...chosen.map(o => el("span", { class: "hub-chip" }, o.icon ? icon(o.icon) : null, o.label))))];
        })));
        open.addEventListener("click", () => dialog.showModal());
        document.querySelector("[data-hub-close]").addEventListener("click", () => dialog.close());
        // Clicking the dimmed area outside the pop-up closes it
        dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
    }

    // Account details: rows like "Jump back in". Edit turns name, username and email into inputs; Save sends them
    // to PUT /api/user. Built-in accounts keep their username (the backend recreates them by username).
    let current = user;
    const form = document.querySelector("[data-hub-account]");
    const fieldsHolder = form.querySelector("[data-hub-fields]");
    const actionsRow = form.querySelector(".hub-rows__actions");
    const message = form.querySelector(".hub-rows__message");
    const editButton = document.querySelector("[data-hub-edit]");
    const say = (text, isError) => { message.textContent = text || ""; message.classList.toggle("is-error", Boolean(isError)); };
    const fields = [
        { key: "name", label: hub.name_label, type: "text", autocomplete: "name" },
        { key: "uid", label: hub.username_label, type: "text", autocomplete: "username",
          locked: () => current.username_locked, hint: hub.username_locked },
        { key: "email", label: hub.email_label, type: "email", autocomplete: "email" },
        { key: "role", label: hub.role_label, readOnly: true },
    ];
    const valueOf = (u, key) => key === "role" ? (u.is_admin ? s.account?.admin_label : (s.login?.user_label || "User")) : (u[key] || "—");

    function drawRows(editing) {
        form.classList.toggle("is-editing", editing);
        actionsRow.hidden = !editing;
        editButton.hidden = editing;
        fieldsHolder.replaceChildren(...fields.map(f => {
            const canEdit = editing && !f.readOnly && !(f.locked && f.locked());
            const id = `hub-field-${f.key}`;
            return el("div", { class: `hub-row${canEdit ? " is-editable" : ""}` },
                el("span", { class: "hub-row__text" },
                    el(canEdit ? "label" : "span", { class: "hub-row__label", for: canEdit ? id : null }, f.label),
                    canEdit
                        ? el("input", { class: "hub-row__input", id, name: f.key, type: f.type, autocomplete: f.autocomplete,
                            value: current[f.key] || "", required: f.key !== "email" ? "" : null, spellcheck: "false" })
                        : el("span", { class: "hub-row__value", translate: f.key === "role" ? null : "no" }, valueOf(current, f.key)),
                    editing && f.locked && f.locked() && f.hint ? el("span", { class: "hub-row__hint" }, f.hint) : null));
        }));
        if (editing) fieldsHolder.querySelector("input")?.focus();
    }

    editButton.addEventListener("click", () => { say(""); drawRows(true); });
    form.querySelector("[data-hub-cancel]").addEventListener("click", () => { say(""); drawRows(false); });
    form.addEventListener("keydown", e => { if (e.key === "Escape" && form.classList.contains("is-editing")) { say(""); drawRows(false); } });
    form.addEventListener("submit", async e => {
        e.preventDefault();
        const body = Object.fromEntries([...form.querySelectorAll("input")].map(input => [input.name, input.value.trim()]));
        const save = form.querySelector('button[type="submit"]');
        save.disabled = true;
        say("");
        try {
            const result = await apiRequest("/api/user", "PUT", body);
            current = result.user || result;   // a username change returns {message, user} with a fresh login cookie
            drawRows(false);
            say(hub.saved || "Saved.");
            showAccount(current);              // header chip and avatar
            document.querySelector("[data-hub-greeting]").textContent = fill(hub.greeting, { name: current.name.trim().split(/\s+/)[0] });
        } catch (error) {
            say(error.message, true);
        }
        save.disabled = false;
    });
    drawRows(false);

    // Your XRCare journey: the one page picked for the user ("For you", from the survey) or, before the survey,
    // a cyan box that opens it; then the Inbox (/inbox/; Newsletters for an admin, who has no inbox) and Trainings (/trainings/)
    const link = (item, { mine = false, survey = false } = {}) =>
        el("a", { class: `hub-link${mine ? " is-mine" : ""}${survey ? " hub-link--survey" : ""}`, href: siteURL(item.url) },
            el("span", { class: "hub-link__icon" }, icon(item.icon)),
            el("span", { class: "hub-link__text" },
                el("span", { class: "hub-link__label" }, item.label, mine ? el("span", { class: "hub-link__badge" }, hub.for_you) : null),
                el("span", { class: "hub-link__desc" }, item.text)),
            icon("fa-solid fa-arrow-right hub-link__arrow"));
    const forYou = (hub.tiles || []).find(tile => tile.key === answers.purpose);
    document.querySelector("[data-hub-tiles]").append(...[
        user.needs_survey
            ? link({ icon: "fa-solid fa-clipboard-list", label: hub.take_survey, text: hub.survey_text, url: "/welcome/" }, { survey: true })
            : forYou ? link(forYou, { mine: true }) : null,
        user.is_admin ? (hub.newsletters_link ? link(hub.newsletters_link) : null) : hub.inbox_link ? link(hub.inbox_link) : null,
        hub.trainings_link ? link(hub.trainings_link) : null,
    ].filter(Boolean));
    // Inbox: the unread count beside its label (js/inbox-notify.js keeps every [data-inbox-badge] up to date)
    const inboxLabel = document.querySelector(`[data-hub-tiles] a[href="${siteURL(hub.inbox_link?.url)}"] .hub-link__label`);
    inboxLabel?.append(el("span", { class: "unread-badge hub-link__unread", "data-inbox-badge": "", hidden: "" }));
    inboxSummary().then(summary => { if (summary) setUnread(summary.unread); });

    // Admins: every user's trainings. The backend only answers this for an admin (GET /api/trainings/users).
    if (user.is_admin) drawTeam(site.settings);
});

// Team trainings (admin only): one row per user, a cell per training, linking to that user's Trainings page
async function drawTeam(settings) {
    const team = settings.hub?.team || {};
    const trainings = settings.trainings?.list || [];
    const box = document.querySelector("[data-hub-team]");
    const body = document.querySelector("[data-hub-team-body]");
    box.hidden = false;
    let users;
    try {
        users = await apiRequest("/api/trainings/users");
    } catch (error) {
        body.append(el("p", { class: "hub-team__note" }, error.status ? error.message : team.error));
        return;
    }
    const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "—");
    const when = iso => iso ? formatDate(iso.slice(0, 10)).long : "—";
    const latest = u => Object.values(u.trainings).map(t => t.last_at).filter(Boolean).sort().at(-1);
    body.append(el("div", { class: "training-table__scroll" }, el("table", { class: "training-table hub-team__table" },
        el("thead", {}, el("tr", {},
            el("th", { scope: "col" }, team.user),
            ...trainings.map(t => el("th", { scope: "col" }, el("i", { class: t.icon, "aria-hidden": "true" }), " ", t.label)),
            el("th", { scope: "col" }, team.last),
            el("th", { scope: "col" }, el("span", { class: "sr-only" }, team.view)))),
        el("tbody", {}, ...users.map(u => el("tr", {},
            el("th", { scope: "row" }, el("span", { class: "hub-team__name" }, u.name), el("span", { class: "hub-team__uid" }, "@" + u.uid)),
            ...trainings.map(t => {
                const sum = u.trainings[t.key];
                return el("td", {}, sum?.sessions
                    ? [el("span", { class: "hub-team__main" }, fill(team.completed, sum)),
                       el("span", { class: "hub-team__sub" }, fill(team.detail, sum))]
                    : el("span", { class: "hub-team__sub" }, team.none));
            }),
            el("td", {}, when(latest(u))),
            el("td", { class: "is-number" }, el("a", { class: "hub__edit", href: siteURL("/trainings/") + "?user=" + encodeURIComponent(u.uid) },
                team.view, el("i", { class: "fa-solid fa-arrow-right", "aria-hidden": "true" })))))))));
}
