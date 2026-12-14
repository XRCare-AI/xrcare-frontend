import { el, siteURL, safeHTML } from './site.js';
 
// About Us layouts used by js/page.js: the heading and intro (`about_hero`) and the team honeycomb (`team`).
 
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const icon = cls => el("i", { class: cls, "aria-hidden": "true" });
const textOf = html => safeHTML(html).textContent;          // "Co-Founder &amp; CPO" -> "Co-Founder & CPO"
const shortName = name => name.split(",")[0].trim();        // "Quyen Ly, MBA, R.Ph." -> "Quyen Ly"
const bareName = name => shortName(name).replace(/^Dr\.?\s+/i, "");
const firstName = name => bareName(name).split(/\s+/)[0];
const initials = name => bareName(name).split(/\s+/).slice(0, 2).map(w => w[0]).join("");
 
// Hero ------------------------------------------------------------------------------------------------------------
 
// Text with the words between [brackets] in the accent color
function accented(text) {
    return text.split(/(\[[^\]]*\])/).filter(Boolean).map(part =>
        part.startsWith("[") ? el("span", { class: "about-hero__accent" }, part.slice(1, -1)) : part);
}
 
export function aboutHero(c, settings) {
    return el("div", { class: "about-hero" },
        el("div", { class: "pagehead__glow", "aria-hidden": "true" }),
        el("div", { class: "container" },
            el("h1", { class: "about-hero__title" }, c.title),
            c.text ? el("p", { class: "about-hero__text" }, ...accented(c.text)) : null,
            el("div", { class: "about-hero__actions reveal", style: { "--delay": "500ms" } },
                c.contact ? el("a", { class: "pill-button", href: siteURL(c.contact.url) }, c.contact.label, icon("fa-solid fa-arrow-right")) : null,
                settings.email ? el("a", { class: "about-hero__email", href: `mailto:${settings.email}` }, settings.email) : null,
                settings.footer_linkedin_url ? el("a", { class: "about-hero__link", href: settings.footer_linkedin_url, target: "_blank", rel: "noopener" },
                    icon("fa-brands fa-linkedin-in"), c.linkedin_label || "LinkedIn", icon("fa-solid fa-arrow-up-right-from-square")) : null)));
}
 
// Team ------------------------------------------------------------------------------------------------------------
 
const GAP = 8;   // px between hexagons
 
// Rows of a honeycomb with `cols` hexagons across. Rows alternate between full and inset (one fewer, shifted half a
// hexagon) so they interlock; whichever start fills every row exactly is used. A short last row is centred as near as
// the honeycomb allows. `start` is the row's left offset in hexagon widths.
function honeycombRows(count, cols) {
    if (cols === 1) return Array.from({ length: count }, (_, r) => ({ take: 1, start: r % 2 ? 0.1 : -0.1 }));
    const fill = inset => {
        const rows = [];
        for (let left = count; left > 0; inset = !inset) {
            const cap = inset ? cols - 1 : cols, take = Math.min(cap, left);
            rows.push({ take, cap, inset });
            left -= take;
        }
        return rows;
    };
    const exact = rows => rows.every(r => r.take === r.cap);
    const rows = [fill(true), fill(false)].find(exact) || fill(false);
    return rows.map(r => {
        const centre = (cols - r.take) / 2;
        const start = r.take === r.cap ? (r.inset ? 0.5 : 0) : (r.inset ? Math.floor(centre - 0.5) + 0.5 : Math.floor(centre));
        return { take: r.take, start };
    });
}
 
function portrait(person, lazy = true) {
    const img = el("img", { class: "hex__image", src: siteURL(person.image), alt: "", loading: lazy ? "lazy" : null });
    // No photo: the person's initials instead
    img.addEventListener("error", () => img.replaceWith(el("span", { class: "hex__initials" }, initials(person.name))), { once: true });
    return img;
}
 
// The team as a honeycomb of portraits with group filters; a portrait opens the person's profile.
export function teamHoneycomb(c, settings) {
    const labels = { open: "Open profile", close: "Close", previous: "Previous profile", next: "Next profile", linkedin: "LinkedIn", ...c.profile };
    const groups = c.groups || [];
    const people = groups.flatMap((g, group) => (g.members || []).map(m => ({ ...m, group })));
    let shown = people;
 
    // Profile dialog ----------------------------------------------------------------------------------------------
    const photo = el("div", { class: "profile__photo hex" });
    const chip = el("span", { class: "profile__group" });
    const name = el("h3", { class: "profile__name", id: "profile-name" });
    const role = el("p", { class: "profile__role" });
    const bio = el("div", { class: "profile__bio" });
    // Logos of the organizations a person has worked with, shown under the photo (only when the member has `logos`)
    const logos = el("div", { class: "profile__logos", role: "list", "aria-label": "Past experience" });
    const count = el("span", { class: "profile__count", "aria-live": "polite" });
    const navButton = (label, cls, step) => {
        const b = el("button", { type: "button", class: "profile__button", "aria-label": label }, icon(cls));
        b.addEventListener("click", () => show(at + step));
        return b;
    };
    const close = el("button", { type: "button", class: "profile__button profile__close", "aria-label": labels.close, autofocus: "" }, icon("fa-solid fa-xmark"));
    const body = el("div", { class: "profile__body" }, chip, name, role, bio,
        el("div", { class: "profile__footer" },
            el("span", { class: "profile__links" },
                settings.email ? el("a", { href: `mailto:${settings.email}` }, settings.email) : null,
                settings.footer_linkedin_url ? el("a", { href: settings.footer_linkedin_url, target: "_blank", rel: "noopener" }, labels.linkedin) : null),
            el("span", { class: "profile__nav" }, count,
                navButton(labels.previous, "fa-solid fa-arrow-left", -1),
                navButton(labels.next, "fa-solid fa-arrow-right", 1))));
    const dialog = el("dialog", { class: "profile", "aria-labelledby": "profile-name" },
        el("div", { class: "profile__sheet" }, close, el("div", { class: "profile__side" }, photo, logos), body));
    document.body.append(dialog);
 
    let at = 0, opener = null;
    const show = i => {
        at = (i + shown.length) % shown.length;
        const p = shown[at];
        photo.replaceChildren(el("span", { class: "hex__inner" }, portrait(p, false)));
        chip.textContent = groups[p.group].heading;
        name.textContent = p.name;
        role.replaceChildren(safeHTML(p.title));
        bio.replaceChildren(...(p.bio || []).map(html => el("p", { html })));
        bio.scrollTop = 0;
        logos.replaceChildren(...(p.logos || []).map(l => {
            const img = el("img", { class: "profile__logo", src: siteURL(l.image), alt: l.name, loading: "lazy" });
            // Missing file: show the organization's name instead of a broken image
            img.addEventListener("error", () => img.replaceWith(el("span", { class: "profile__logo-name" }, l.name)), { once: true });
            return el("span", { class: "profile__logo-item", role: "listitem", title: l.name }, img);
        }));
        logos.hidden = !(p.logos || []).length;
        count.textContent = `${at + 1} / ${shown.length}`;
        body.classList.remove("is-swapping");
        void body.offsetWidth;   // restart the swap animation
        body.classList.add("is-swapping");
    };
    const open = i => {
        opener = document.activeElement;
        show(i);
        dialog.showModal();
    };
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });   // the backdrop
    dialog.addEventListener("keydown", e => {
        if (e.key === "ArrowLeft") show(at - 1);
        if (e.key === "ArrowRight") show(at + 1);
    });
    dialog.addEventListener("close", () => opener?.focus());
 
    // Honeycomb ---------------------------------------------------------------------------------------------------
    const appear = "IntersectionObserver" in window && !reducedMotion ? new IntersectionObserver(entries => entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        appear.unobserve(entry.target);
    }), { threshold: 0.15 }) : null;
 
    const card = (p, row, col) => {
        const b = el("button", { type: "button", class: "hex-card", "aria-haspopup": "dialog",
            "aria-label": `${p.name}, ${textOf(p.title)}. ${labels.open}.`, style: { "--delay": `${row * 120 + col * 80}ms` } },
            el("span", { class: "hex" },
                el("span", { class: "hex__inner" }, portrait(p),
                    el("span", { class: "hex-card__pill" },
                        el("b", {}, firstName(p.name)),
                        el("span", { html: p.title })))));
        b.addEventListener("click", () => open(shown.indexOf(p)));
        if (appear) appear.observe(b); else b.classList.add("is-in");
        return b;
    };
 
    const grid = el("div", { class: "honeycomb" });
    const holder = el("div", { class: "team__honeycomb" }, grid);
    let built = "";
    const layout = () => {
        const width = holder.clientWidth;
        if (!width) return;
        const cols = width > 820 ? 4 : width > 420 ? 2 : 1;
        const w = cols === 1 ? Math.min(width, 220) : Math.min(210, (width - (cols - 1) * GAP) / cols);
        grid.style.setProperty("--w", `${w}px`);
        grid.style.setProperty("--g", `${GAP}px`);
        grid.style.width = `${cols * w + (cols - 1) * GAP}px`;
        const key = `${cols}|${shown.map(p => people.indexOf(p))}`;
        if (key === built) return;
        built = key;
        grid.classList.toggle("honeycomb--single", cols === 1);
        let next = 0;
        grid.replaceChildren(...honeycombRows(shown.length, cols).map((row, r) => {
            const members = shown.slice(next, next + row.take).map((p, j) => card(p, r, j));
            next += row.take;
            return el("div", { class: "honeycomb__row", style: { "--x": row.start } }, ...members);
        }));
    };
    new ResizeObserver(layout).observe(holder);
 
    // Portraits drift a little against the scroll
    if (!reducedMotion) {
        let queued = false;
        const drift = () => {
            queued = false;
            const mid = innerHeight / 2;
            grid.querySelectorAll(".hex-card").forEach(cardEl => {
                const r = cardEl.getBoundingClientRect();
                if (r.bottom < 0 || r.top > innerHeight) return;
                const y = Math.max(-24, Math.min(24, (r.top + r.height / 2 - mid) * -0.06));
                cardEl.style.setProperty("--py", `${y.toFixed(1)}px`);
            });
        };
        addEventListener("scroll", () => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(drift);
        }, { passive: true });
    }
 
    const filters = el("div", { class: "team__filters", role: "group", "aria-label": c.filter_label || "Filter the team" },
        ...[c.all_label || "All", ...groups.map(g => g.heading)].map((label, i) => {
            const b = el("button", { type: "button", class: "team__filter", "aria-pressed": String(i === 0) }, label);
            b.addEventListener("click", () => {
                filters.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
                shown = i ? people.filter(p => p.group === i - 1) : people;
                layout();
            });
            return b;
        }));
 
    return el("div", { class: "team" },
        el("div", { class: "container" },
            c.heading ? el("h2", { class: "team__heading reveal" }, c.heading) : null,
            el("div", { class: "reveal", style: { "--delay": "120ms" } }, filters),
            holder));
}
 