import { apiRequest } from './api/config.js';
import { getSite, siteURL, el } from './site.js';
import { currentUser } from './account.js';

// Every page, for a logged-in member: the unread count on the account menu ([data-inbox-badge]) and, when a
// newsletter has arrived since their last visit, a pop-up in the bottom-left corner (the chat bubble is on the right).
// The backend picks the newsletter and remembers it has popped up (GET /api/inbox/summary), so each one pops up
// once. What the member does with the pop-up is reported for the newsletter's stats (POST /api/inbox/<id>/events).
// Logged out, as an admin (admins have no inbox), or with no backend, nothing appears.

const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");

// Badges anywhere on the page; js/inbox.js calls this when the member reads or archives something
export function setUnread(count) {
    document.querySelectorAll("[data-inbox-badge]").forEach(badge => {
        badge.textContent = count > 99 ? "99+" : String(count);
        badge.hidden = !count;
        badge.setAttribute("aria-label", `${count} unread`);
    });
}

// Report a pop-up or reading interaction; tracking never gets in the way of the page
export function track(messageId, type, detail) {
    return apiRequest(`/api/inbox/${messageId}/events`, "POST", detail ? { type, detail } : { type }).catch(() => null);
}

// {unread, popup, more} for the logged-in member, or null (logged out / no backend); asked once per page
let summaryRequest;
export function inboxSummary() {
    summaryRequest ??= currentUser().then(user => user && !user.is_admin ? apiRequest("/api/inbox/summary") : null).catch(() => null);
    return summaryRequest;
}

document.addEventListener("DOMContentLoaded", async () => {
    const summary = await inboxSummary();
    if (!summary) return;
    setUnread(summary.unread);
    // The inbox shows the new message already, and an admin on the Newsletters page has just sent it
    if (summary.popup && !document.querySelector("[data-inbox], [data-newsletters]")) showPopup(summary.popup, summary.more);
});

async function showPopup(message, more) {
    const { settings } = await getSite();
    const text = settings.inbox || {};
    const newsletter = message.newsletter;
    const readURL = siteURL("/inbox/") + "?id=" + message.id;

    const close = el("button", { type: "button", class: "inbox-popup__close", "aria-label": text.popup_close || "Close" },
        el("i", { class: "fa-solid fa-xmark", "aria-hidden": "true" }));
    const later = el("button", { type: "button", class: "inbox-popup__later" }, text.popup_later || "Later");
    const read = el("a", { class: "pill-button pill-button--small inbox-popup__read", href: readURL },
        text.popup_read || "Read now", el("i", { class: "fa-solid fa-arrow-right", "aria-hidden": "true" }));
    const popup = el("aside", { class: "inbox-popup", role: "dialog", "aria-modal": "false", "aria-labelledby": "inbox-popup-title" },
        el("div", { class: "inbox-popup__content" },
            el("p", { class: "inbox-popup__kicker" }, el("i", { class: "fa-solid fa-envelope-open-text", "aria-hidden": "true" }), " ",
                text.popup_kicker || "New in your inbox",
                more ? el("span", { class: "inbox-popup__more" }, fill(text.popup_more, { count: more })) : null),
            el("h2", { class: "inbox-popup__title", id: "inbox-popup-title" }, newsletter.title),
            newsletter.summary ? el("p", { class: "inbox-popup__summary" }, newsletter.summary) : null,
            el("div", { class: "inbox-popup__actions" }, read, later)),
        close);
    document.body.append(popup);
    requestAnimationFrame(() => popup.classList.add("is-open"));
    track(message.id, "popup_shown");

    const dismiss = () => {
        track(message.id, "popup_dismissed");
        popup.classList.remove("is-open");
        setTimeout(() => popup.remove(), 400);
        document.removeEventListener("keydown", onKey);
    };
    const onKey = event => { if (event.key === "Escape") dismiss(); };
    close.addEventListener("click", dismiss);
    later.addEventListener("click", dismiss);
    document.addEventListener("keydown", onKey);
    // Wait for the event to be stored before leaving the page (keepalive isn't available through apiRequest)
    read.addEventListener("click", async event => {
        event.preventDefault();
        await track(message.id, "popup_opened");
        location.href = readURL;
    });
}
