import { getSite, siteURL, el, safeHTML, textToHTML } from './site.js';
import { apiRequest } from './api/config.js';
import { currentUser, backendUnreachable } from './account.js';

// Newsletters (/inbox/newsletters/, admins only): every newsletter with its numbers; write one (or start from an
// article) in the editor, with a live preview of how it looks in the inbox; send it to every member, or only the
// ones ticked under "Send to"; open its stats
// (who opened it, views, links clicked, what the pop-up did). The backend refuses all of this for non-admins.

const icon = cls => el("i", { class: cls, "aria-hidden": "true" });
const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
const day = iso => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const moment = iso => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

let text = {};
let inboxText = {};   // the inbox's own wording, for the preview
let articles = [];
let members = [];     // everyone who can get a newsletter {id, name, uid}, for "Send to"
let newsletters = [];
let editing = null;   // the newsletter open in the editor (null = a new one)
let me = null;        // the admin, whose name is the sender unless "From" says otherwise

document.addEventListener("DOMContentLoaded", async () => {
    const [user, site] = await Promise.all([currentUser(), getSite()]);
    text = site.settings.newsletters || {};
    inboxText = site.settings.inbox || {};
    const status = document.querySelector("[data-newsletters-status]");
    if (!user) {
        if (backendUnreachable()) { status.textContent = text.error; return; }
        location.replace(siteURL("/login/") + "?next=" + encodeURIComponent(location.pathname));
        return;
    }
    if (!user.is_admin) { status.textContent = text.admin_only; return; }
    me = user;

    try {
        [newsletters, { articles }, members] = await Promise.all([
            apiRequest("/api/newsletters"),
            apiRequest("/api/articles").catch(() => ({ articles: [] })),
            apiRequest("/api/newsletters/members").catch(() => []),
        ]);
    } catch (error) {
        status.textContent = error.status ? error.message : text.error;
        return;
    }
    status.hidden = true;
    document.querySelector("[data-newsletters-main]").hidden = false;

    const picker = document.querySelector("[data-newsletters-from-article]");
    picker.append(el("option", { value: "" }, text.from_article_none),
        ...articles.map(a => el("option", { value: a.slug }, a.title)));
    picker.hidden = !articles.length;
    picker.addEventListener("change", async () => {
        if (!picker.value) return;
        try {
            const draft = await apiRequest("/api/newsletters", "POST", { from_article: picker.value });
            newsletters.unshift(draft);
            drawList();
            openEditor(draft);
        } catch (error) {
            say(error.message, true);
        }
        picker.value = "";
    });
    document.querySelector("[data-newsletters-new]").addEventListener("click", () => openEditor(null));
    setUpEditor();
    setUpDialogClose(document.querySelector("[data-newsletters-stats]"), "[data-newsletters-stats-close]");
    drawList();
});

function say(message, isError, selector = "[data-newsletters-message]") {
    const node = document.querySelector(selector);
    node.textContent = message || "";
    node.classList.toggle("is-error", Boolean(isError));
}

function setUpDialogClose(dialog, buttonSelector) {
    dialog.querySelector(buttonSelector).addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
}

// The list: one card per newsletter with its status, headline numbers and actions
function drawList() {
    const list = document.querySelector("[data-newsletters-list]");
    if (!newsletters.length) {
        list.replaceChildren(el("li", { class: "inbox-list__empty" }, text.empty));
        return;
    }
    list.replaceChildren(...newsletters.map(n => {
        const s = n.stats;
        const sent = n.status === "sent";
        const button = (label, cls, handler, extra = "") => {
            const b = el("button", { type: "button", class: `hub__edit ${extra}` }, icon(cls), label);
            b.addEventListener("click", handler);
            return b;
        };
        return el("li", { class: "newsletter-card" },
            el("div", { class: "newsletter-card__main" },
                el("span", { class: `newsletter-card__status${sent ? " is-sent" : ""}` },
                    sent ? fill(text.sent, { date: day(n.sent_at) }) : text.draft),
                el("h2", { class: "newsletter-card__title" }, n.title),
                n.summary ? el("p", { class: "newsletter-card__summary" }, n.summary) : null),
            sent ? el("dl", { class: "newsletter-card__stats" },
                stat(text.recipients, s.recipients),
                stat(text.open_rate, s.open_rate + "%"),
                stat(text.views, s.views),
                stat(text.clicks, s.clicks)) : null,
            el("div", { class: "newsletter-card__actions" },
                button(text.edit, "fa-solid fa-pen", () => openEditor(n)),
                sent ? button(text.stats, "fa-solid fa-chart-simple", () => openStats(n)) : null,
                button(text.delete, "fa-solid fa-trash", () => remove(n), "newsletter-card__delete")));
    }));
}

const stat = (label, value) => el("div", { class: "newsletter-card__stat" }, el("dt", {}, label), el("dd", {}, String(value)));

async function remove(n) {
    if (!confirm(fill(text.confirm_delete, { title: n.title }))) return;
    try {
        await apiRequest(`/api/newsletters/${n.id}`, "DELETE");
        newsletters = newsletters.filter(other => other.id !== n.id);
        drawList();
    } catch (error) {
        say(error.message, true);
    }
}

// Editor: the fields on the left, the newsletter as members will see it on the right
const FIELDS = [
    { key: "title", tag: "input", required: true, maxlength: 255 },
    { key: "summary", tag: "textarea", rows: 2, maxlength: 500, hint: "summary_hint" },
    { key: "body", tag: "textarea", rows: 12, required: true, hint: "body_hint" },
    { key: "article_slug", tag: "select" },
    { key: "author", tag: "input", maxlength: 128 },
];
const LABELS = { title: "title_label", summary: "summary_label", body: "body_label",
    article_slug: "article_label", author: "author_label" };

function setUpEditor() {
    const dialog = document.querySelector("[data-newsletters-editor]");
    const form = document.querySelector("[data-newsletters-form]");
    document.querySelector("[data-newsletters-fields]").replaceChildren(...FIELDS.map(f => {
        const id = `newsletter-${f.key}`;
        const input = el(f.tag, { class: "hub-row__input", id, name: f.key, rows: f.rows, maxlength: f.maxlength,
            required: f.required ? "" : null, type: f.tag === "input" ? "text" : null,
            "aria-describedby": f.hint ? id + "-hint" : null });
        if (f.tag === "select") input.append(el("option", { value: "" }, text.article_none), ...articles.map(a => el("option", { value: a.slug }, a.title)));
        return el("div", { class: "hub-row is-editable newsletter-editor__field" },
            el("span", { class: "hub-row__text" },
                el("label", { class: "hub-row__label", for: id }, text[LABELS[f.key]]),
                input,
                f.hint ? el("span", { class: "hub-row__hint", id: id + "-hint" }, text[f.hint]) : null));
    }), recipientsField());
    form.addEventListener("input", drawPreview);
    form.addEventListener("change", drawSendLabel);
    setUpDialogClose(dialog, "[data-newsletters-close]");
    form.addEventListener("submit", async event => {
        event.preventDefault();
        await save();
    });
    document.querySelector("[data-newsletters-send]").addEventListener("click", async () => {
        const values = formValues();
        const chosen = chosenMembers();
        if (chosen && !chosen.length) {
            say(text.recipients_none, true, "[data-newsletters-editor-message]");
            return;
        }
        const title = values.title || editing?.title || "";
        const question = chosen ? fill(text.confirm_send_some, { title, count: chosen.length }) : fill(text.confirm_send, { title });
        if (!confirm(question)) return;
        const saved = await save();
        if (!saved) return;
        const button = document.querySelector("[data-newsletters-send]");
        button.disabled = true;
        try {
            const result = await apiRequest(`/api/newsletters/${saved.id}/send`, "POST", chosen ? { user_ids: chosen } : {});
            replace(result.newsletter);
            dialog.close();
            say(result.message);
        } catch (error) {
            say(error.message, true, "[data-newsletters-editor-message]");
        }
        button.disabled = false;
    });
}

// "Send to": All members (the default) or Choose members, which shows a tick list of everyone
function recipientsField() {
    const choice = (value, label) => el("label", { class: "newsletter-recipients__choice" },
        el("input", { type: "radio", name: "recipients", value, checked: value === "all" ? "" : null }), el("span", {}, label));
    const list = el("div", { class: "newsletter-recipients__list", "data-newsletters-members": "", hidden: "" },
        ...members.map(m => el("label", { class: "newsletter-recipients__member" },
            el("input", { type: "checkbox", name: "member", value: String(m.id) }),
            el("span", { translate: "no" }, m.name), el("span", { class: "hub-team__uid" }, "@" + m.uid))));
    const field = el("fieldset", { class: "hub-row is-editable newsletter-editor__field newsletter-recipients" },
        el("legend", { class: "hub-row__label" }, text.recipients_label),
        el("div", { class: "newsletter-recipients__choices" }, choice("all", text.recipients_all), choice("some", text.recipients_some)),
        list);
    field.addEventListener("change", () => { list.hidden = field.querySelector("input[name=recipients]:checked").value !== "some"; });
    return field;
}

// The ids ticked under "Choose members", or null for everyone
function chosenMembers() {
    const form = document.querySelector("[data-newsletters-form]");
    if (form.querySelector("input[name=recipients]:checked")?.value !== "some") return null;
    return [...form.querySelectorAll("input[name=member]:checked")].map(box => Number(box.value));
}

function resetRecipients() {
    const form = document.querySelector("[data-newsletters-form]");
    form.querySelector("input[name=recipients][value=all]").checked = true;
    form.querySelectorAll("input[name=member]").forEach(box => { box.checked = false; });
    form.querySelector("[data-newsletters-members]").hidden = true;
}

function drawSendLabel() {
    const chosen = chosenMembers();
    const sent = editing?.status === "sent";
    document.querySelector("[data-newsletters-send] span").textContent = chosen
        ? fill(chosen.length === 1 ? text.send_one : text.send_some, { count: chosen.length })
        : sent ? text.resend : text.send;
}

function formValues() {
    const form = document.querySelector("[data-newsletters-form]");
    return Object.fromEntries(FIELDS.map(f => [f.key, form.elements[f.key].value]));
}

function replace(newsletter) {
    const i = newsletters.findIndex(n => n.id === newsletter.id);
    if (i === -1) newsletters.unshift(newsletter);
    else newsletters[i] = newsletter;
    editing = newsletter;
    drawList();
}

// Save the editor (POST a new one, PUT an existing one); returns the saved newsletter, or null after an error
async function save() {
    const values = formValues();
    values.body = textToHTML(values.body);
    if (!values.title.trim() || !values.body.trim()) {
        say(`${text.title_label} / ${text.body_label}: required`, true, "[data-newsletters-editor-message]");
        return null;
    }
    if (!values.author.trim()) delete values.author;   // the backend fills in the admin's name
    const button = document.querySelector("[data-newsletters-save]");
    button.disabled = true;
    say("", false, "[data-newsletters-editor-message]");
    try {
        const saved = editing
            ? await apiRequest(`/api/newsletters/${editing.id}`, "PUT", values)
            : await apiRequest("/api/newsletters", "POST", values);
        replace(saved);
        drawEditorChrome();
        say(text.saved, false, "[data-newsletters-editor-message]");
        return saved;
    } catch (error) {
        say(error.message, true, "[data-newsletters-editor-message]");
        return null;
    } finally {
        button.disabled = false;
    }
}

function openEditor(newsletter) {
    editing = newsletter;
    const form = document.querySelector("[data-newsletters-form]");
    FIELDS.forEach(f => { form.elements[f.key].value = newsletter?.[f.key] ?? ""; });
    form.elements.author.placeholder = me.name;
    resetRecipients();
    say("", false, "[data-newsletters-editor-message]");
    drawEditorChrome();
    drawPreview();
    document.querySelector("[data-newsletters-editor]").showModal();
    form.elements.title.focus();
    // Opening from the list has no body yet: fetch it
    if (newsletter && newsletter.body === undefined) {
        apiRequest(`/api/newsletters/${newsletter.id}`).then(full => {
            if (editing?.id !== full.id) return;
            editing = full;
            form.elements.body.value = full.body;
            drawPreview();
        }).catch(error => say(error.message, true, "[data-newsletters-editor-message]"));
    }
}

function drawEditorChrome() {
    const sent = editing?.status === "sent";
    document.querySelector("[data-newsletters-editor-heading]").textContent = editing ? editing.title : text.new;
    document.querySelector("[data-newsletters-save]").textContent = sent ? text.save_sent : text.save;
    drawSendLabel();
}

function drawPreview() {
    const v = formValues();
    const article = articles.find(a => a.slug === v.article_slug);
    document.querySelector("[data-newsletters-preview]").replaceChildren(
        el("h2", { class: "inbox-message__title" }, v.title || "—"),
        el("p", { class: "inbox-message__meta" }, fill(inboxText.from, { author: v.author.trim() || editing?.author || me.name })),
        el("div", { class: "article-body inbox-message__body" }, safeHTML(textToHTML(v.body))),
        article ? el("span", { class: "pill-button inbox-message__article" }, article.title, icon("fa-solid fa-arrow-right")) : null);
}

// Stats: headline numbers, views per day, links clicked and one row per member
async function openStats(n) {
    const dialog = document.querySelector("[data-newsletters-stats]");
    const body = document.querySelector("[data-newsletters-stats-body]");
    document.querySelector("[data-newsletters-stats-heading]").textContent = n.title;
    body.replaceChildren(el("p", { role: "status" }, text.loading));
    dialog.showModal();
    let data;
    try {
        data = await apiRequest(`/api/newsletters/${n.id}/stats`);
    } catch (error) {
        body.replaceChildren(el("p", { class: "hub-rows__message is-error" }, error.message));
        return;
    }
    const s = data.stats;
    replace({ ...n, stats: s });
    const tile = (label, value, note) => el("div", { class: "newsletter-stats__tile" },
        el("span", { class: "newsletter-stats__label" }, label),
        el("strong", { class: "newsletter-stats__value" }, String(value)),
        note ? el("span", { class: "newsletter-stats__note" }, note) : null);
    const most = Math.max(1, ...data.views_by_day.map(d => d.views));
    body.replaceChildren(
        el("div", { class: "newsletter-stats__tiles" },
            tile(text.recipients, s.recipients),
            tile(text.opened, s.opened, fill(text.open_rate_note, { rate: s.open_rate })),
            tile(text.views, s.views),
            tile(text.clicks, s.clicks, fill(text.clickers, { count: s.clickers, rate: s.click_rate })),
            tile(text.read_complete, s.read_complete),
            tile(text.popup, s.popup_shown, fill(text.popup_detail, { opened: s.popup_opened, dismissed: s.popup_dismissed }))),
        el("h3", { class: "newsletter-stats__heading" }, text.per_day_heading),
        data.views_by_day.length
            ? el("ul", { class: "newsletter-stats__bars" }, ...data.views_by_day.map(d =>
                el("li", {},
                    el("span", { class: "newsletter-stats__bar-label" }, day(d.date + "T12:00:00")),
                    el("span", { class: "newsletter-stats__bar" }, el("span", { style: { width: `${(100 * d.views) / most}%` } })),
                    el("span", { class: "newsletter-stats__bar-value" }, String(d.views)))))
            : el("p", { class: "newsletter-stats__empty" }, text.per_day_empty),
        el("h3", { class: "newsletter-stats__heading" }, text.links_heading),
        data.links.length
            ? el("ul", { class: "newsletter-stats__links" }, ...data.links.map(l =>
                el("li", {}, el("span", { class: "newsletter-stats__url", translate: "no" }, l.url), el("strong", {}, String(l.clicks)))))
            : el("p", { class: "newsletter-stats__empty" }, text.links_empty),
        el("div", { class: "training-table__scroll" }, el("table", { class: "training-table" },
            el("thead", {}, el("tr", {}, ...[text.table_member, text.table_opened, text.table_views, text.table_clicks, text.table_read, text.table_popup]
                .map(label => el("th", { scope: "col" }, label)))),
            el("tbody", {}, ...data.recipients.map(r => el("tr", {},
                el("th", { scope: "row" }, el("span", { class: "hub-team__name", translate: "no" }, r.name), r.uid ? el("span", { class: "hub-team__uid" }, "@" + r.uid) : null),
                el("td", {}, r.opened_at ? moment(r.opened_at) : text.not_opened),
                el("td", { class: "is-number" }, String(r.views)),
                el("td", { class: "is-number" }, String(r.clicks)),
                el("td", {}, r.read_complete ? text.read_yes : text.read_no),
                el("td", {}, text.popup_states?.[r.popup] || text.read_no)))))));
}
