import { getSite, siteURL, el, safeHTML, textToHTML } from './site.js';
import { apiRequest } from './api/config.js';
import { currentUser, backendUnreachable } from './account.js';
import { setUnread, track } from './inbox-notify.js';

// Inbox (/inbox/): the member's newsletters, newest first, with Inbox / Archived tabs. Choosing one opens it beside
// the list (?id=<message id>, so a link from the pop-up or a refresh opens the same one). Opening counts a view on
// the backend (GET /api/inbox/<id>); following a link in it, and scrolling to its end, are reported too
// (js/inbox-notify.js track()), so admins can see how each newsletter did.

const params = new URLSearchParams(location.search);
const icon = cls => el("i", { class: cls, "aria-hidden": "true" });
const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
const when = iso => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const longWhen = iso => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

let text = {};
let box = "inbox";
let messages = [];
let openId = Number(params.get("id")) || null;
let unread = 0;

document.addEventListener("DOMContentLoaded", async () => {
    const [user, site] = await Promise.all([currentUser(), getSite()]);
    text = site.settings.inbox || {};
    const status = document.querySelector("[data-inbox-status]");
    if (!user) {
        if (backendUnreachable()) { status.textContent = text.error; return; }
        location.replace(siteURL("/login/") + "?next=" + encodeURIComponent(location.pathname + location.search));
        return;
    }
    // Admins have no inbox; they write the newsletters
    if (user.is_admin) {
        location.replace(siteURL("/inbox/newsletters/"));
        return;
    }

    document.querySelectorAll("[data-inbox-box]").forEach(tab => tab.addEventListener("click", () => {
        if (tab.dataset.inboxBox === box) return;
        box = tab.dataset.inboxBox;
        document.querySelectorAll("[data-inbox-box]").forEach(t => t.setAttribute("aria-selected", String(t === tab)));
        loadList();
    }));
    document.querySelector("[data-inbox-read-all]").addEventListener("click", async () => {
        const result = await apiRequest("/api/inbox", "PUT", { read: true }).catch(() => null);
        if (!result) return;
        messages.forEach(m => { m.read = true; });
        updateUnread(result.unread);
        drawList();
    });
    addEventListener("popstate", () => {
        openId = Number(new URLSearchParams(location.search).get("id")) || null;
        openId ? openMessage(openId, { push: false }) : drawEmptyReader();
        drawList();
    });

    try {
        await loadList(true);
    } catch (error) {
        status.textContent = error.status ? error.message : text.error;
        return;
    }
    status.hidden = true;
    document.querySelector("[data-inbox-layout]").hidden = false;
    if (openId) openMessage(openId, { push: false });
    else drawEmptyReader();
});

async function loadList(firstTime = false) {
    const list = document.querySelector("[data-inbox-list]");
    let data;
    try {
        data = await apiRequest("/api/inbox" + (box === "archived" ? "?box=archived" : ""));
    } catch (error) {
        if (firstTime) throw error;
        list.replaceChildren(el("li", { class: "inbox-list__empty" }, error.message));
        return;
    }
    messages = data.messages;
    updateUnread(data.unread);
    drawList();
}

function updateUnread(count) {
    unread = count;
    setUnread(count);
    document.querySelector("[data-inbox-read-all]").hidden = !(box === "inbox" && count);
}

function drawList() {
    const list = document.querySelector("[data-inbox-list]");
    if (!messages.length) {
        list.replaceChildren(el("li", { class: "inbox-list__empty" }, box === "archived" ? text.empty_archived : text.empty));
        return;
    }
    list.replaceChildren(...messages.map(m => {
        const n = m.newsletter;
        const link = el("a", {
            class: `inbox-item${m.read ? "" : " is-unread"}${m.id === openId ? " is-open" : ""}`,
            href: siteURL("/inbox/") + "?id=" + m.id,
            "aria-current": m.id === openId ? "true" : null,
        },
            el("span", { class: "inbox-item__dot", "aria-hidden": "true" }),
            el("span", { class: "inbox-item__text" },
                el("span", { class: "inbox-item__top" },
                    el("span", { class: "inbox-item__from", translate: "no" }, n.author),
                    el("time", { class: "inbox-item__date", datetime: m.delivered_at }, when(m.delivered_at))),
                el("span", { class: "inbox-item__title" }, m.read ? null : el("span", { class: "sr-only" }, (text.unread || "Unread") + ": "), n.title),
                n.summary ? el("span", { class: "inbox-item__summary" }, n.summary) : null));
        link.addEventListener("click", event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;   // new tab: let it go
            event.preventDefault();
            openMessage(m.id);
        });
        return el("li", {}, link);
    }));
}

function drawEmptyReader() {
    document.querySelector("[data-inbox-layout]").classList.remove("is-reading");
    document.querySelector("[data-inbox-reader]").replaceChildren(
        el("div", { class: "inbox__choose" }, icon("fa-regular fa-envelope-open"), el("p", {}, messages.length ? text.choose : text.empty)));
}

let readObserver;
async function openMessage(id, { push = true } = {}) {
    openId = id;
    if (push) history.pushState(null, "", siteURL("/inbox/") + "?id=" + id);
    const layout = document.querySelector("[data-inbox-layout]");
    const reader = document.querySelector("[data-inbox-reader]");
    layout.classList.add("is-reading");
    reader.replaceChildren(el("p", { class: "inbox__choose", role: "status" }, text.loading));
    drawList();

    let message;
    try {
        message = await apiRequest(`/api/inbox/${id}`);   // counts a view
    } catch (error) {
        reader.replaceChildren(el("div", { class: "inbox__choose" }, icon("fa-solid fa-circle-exclamation"),
            el("p", {}, error.status ? error.message : text.error)));
        return;
    }
    if (openId !== id) return;   // another message was chosen meanwhile
    updateUnread(message.unread);
    const listed = messages.find(m => m.id === id);
    if (listed) listed.read = true;
    drawList();

    const n = message.newsletter;
    const body = el("div", { class: "article-body inbox-message__body" }, safeHTML(textToHTML(n.body)));
    // Links in the newsletter: report the click, then follow it (a new tab or window is reported without waiting)
    body.addEventListener("click", async event => {
        const link = event.target.closest("a[href]");
        if (!link) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) { track(id, "click", link.href); return; }
        event.preventDefault();
        await track(id, "click", link.href);
        location.href = link.href;
    });
    const article = message.article
        ? el("a", { class: "pill-button inbox-message__article", href: siteURL("/articles/post/") + "?slug=" + encodeURIComponent(message.article.slug) },
            message.article.title, icon("fa-solid fa-arrow-right"))
        : null;
    article?.addEventListener("click", async event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) { track(id, "click", article.href); return; }
        event.preventDefault();
        await track(id, "click", article.href);
        location.href = article.href;
    });

    const back = el("button", { type: "button", class: "hub__edit inbox-message__back" }, icon("fa-solid fa-arrow-left"), text.back_to_list);
    back.addEventListener("click", () => {
        openId = null;
        history.pushState(null, "", siteURL("/inbox/"));
        drawEmptyReader();
        drawList();
    });
    const markUnread = el("button", { type: "button", class: "hub__edit" }, icon("fa-regular fa-envelope"), text.mark_unread);
    markUnread.addEventListener("click", async () => {
        const result = await apiRequest(`/api/inbox/${id}`, "PUT", { read: false }).catch(() => null);
        if (!result) return;
        if (listed) listed.read = false;
        updateUnread(result.unread);
        back.click();
    });
    const archive = el("button", { type: "button", class: "hub__edit" },
        icon(message.archived ? "fa-solid fa-inbox" : "fa-solid fa-box-archive"), message.archived ? text.unarchive : text.archive);
    archive.addEventListener("click", async () => {
        const result = await apiRequest(`/api/inbox/${id}`, "PUT", { archived: !message.archived }).catch(() => null);
        if (!result) return;
        messages = messages.filter(m => m.id !== id);
        updateUnread(result.unread);
        back.click();
    });

    const end = el("div", { class: "inbox-message__end", "aria-hidden": "true" });
    reader.replaceChildren(el("article", { class: "inbox-message" },
        el("div", { class: "inbox-message__actions" }, back, el("span", { class: "inbox-message__spacer" }), markUnread, archive),
        el("h2", { class: "inbox-message__title", tabindex: "-1" }, n.title),
        el("p", { class: "inbox-message__meta" },
            el("span", { translate: "no" }, fill(text.from, { author: n.author })), " · ",
            el("time", { datetime: message.delivered_at }, longWhen(message.delivered_at))),
        body, article, end));
    if (push) reader.querySelector(".inbox-message__title").focus({ preventScroll: true });

    // Reaching the end of the newsletter counts once per opening
    readObserver?.disconnect();
    readObserver = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) {
            readObserver.disconnect();
            track(id, "read_complete");
        }
    });
    readObserver.observe(end);
}

