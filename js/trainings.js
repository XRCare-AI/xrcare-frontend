import { getSite, siteURL, el } from './site.js';
import { apiRequest } from './api/config.js';
import { currentUser, backendUnreachable } from './account.js';

// Trainings (/trainings/): one tab per training in the "trainings" setting (_data/site.yml), filled with the
// user's sessions from GET /api/trainings (an admin can open anyone's with ?user=<uid>, from My Hub's Team trainings). Each tab has: the latest week against the first (stat tiles), score and
// errors per session, where the errors were, the skill measures with their targets, and a table of sessions.
// Charts are SVG drawn at the box's real width (redrawn when it changes); colors come from the Sass
// (_sass/pages/_trainings.scss), so a user's own theme repaints them like the rest of the site.
const DAY = 864e5;
const SVG_NS = "http://www.w3.org/2000/svg";

const svg = (tag, attrs = {}, ...children) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) if (value != null) node.setAttribute(key, value);
    node.append(...children.flat(Infinity).filter(c => c != null));
    return node;
};
const icon = cls => el("i", { class: cls, "aria-hidden": "true" });
const fill = (text, values) => (text || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);
const mean = (list, fn) => (list.length ? sum(list, fn) / list.length : null);
const round = (value, digits = 0) => (value == null ? null : Number(value.toFixed(digits)));
const time = s => new Date(s.started_at).getTime();
const shortDate = s => new Date(s.started_at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const longDate = s => new Date(s.started_at).toLocaleString(undefined,
    { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const duration = seconds => {
    const minutes = Math.round(seconds / 60);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
};

document.addEventListener("DOMContentLoaded", async () => {
    const [user, site] = await Promise.all([currentUser(), getSite()]);
    const text = site.settings.trainings || {};
    const status = document.querySelector("[data-trainings-status]");
    if (!user) {
        if (backendUnreachable()) { status.textContent = text.error; return; }
        location.replace(siteURL("/login/") + "?next=" + encodeURIComponent(location.pathname));
        return;
    }
    // ?user=<uid>: an admin looking at someone else's trainings (the backend refuses anyone else with 403)
    const uid = new URLSearchParams(location.search).get("user");
    let data;
    try {
        data = await apiRequest("/api/trainings" + (uid ? "?uid=" + encodeURIComponent(uid) : ""));
    } catch (error) {
        status.textContent = error.status ? error.message : text.error;
        return;
    }
    status.hidden = true;
    if (data.user && data.user.uid !== user.uid) {
        // (the attribute goes too, so js/main.js never puts the plain wording back)
        [["trainings.heading", text.viewing], ["trainings.intro", text.viewing_intro]].forEach(([key, wording]) => {
            const node = document.querySelector(`[data-site-text="${key}"]`);
            node.removeAttribute("data-site-text");
            node.textContent = fill(wording, { name: data.user.name });
        });
    }

    // Tabs (same look as Preferences); the open one is kept in the address (#cpr, #iv)
    const trainings = text.list || [];
    const tabs = document.querySelector("[data-trainings-tabs]");
    const panels = document.querySelector("[data-trainings-panels]");
    tabs.setAttribute("aria-label", text.heading);
    const buttons = trainings.map(t => el("button", {
        type: "button", role: "tab", class: "prefs-tabs__tab", id: `training-tab-${t.key}`,
        "aria-controls": `training-panel-${t.key}`,
    }, icon(t.icon), t.label));
    const sections = trainings.map(t => {
        const panel = el("section", { class: "training", id: `training-panel-${t.key}`, role: "tabpanel",
            "aria-labelledby": `training-tab-${t.key}` });
        drawTraining(panel, t, data[t.key] || [], text);
        return panel;
    });
    tabs.append(...buttons);
    panels.append(...sections);
    tabs.hidden = false;

    const open = (index, focus) => {
        buttons.forEach((button, i) => {
            button.setAttribute("aria-selected", String(i === index));
            button.tabIndex = i === index ? 0 : -1;
            sections[i].hidden = i !== index;
        });
        if (focus) buttons[index].focus();
        history.replaceState(null, "", "#" + trainings[index].key);
    };
    buttons.forEach((button, i) => {
        button.addEventListener("click", () => open(i));
        button.addEventListener("keydown", e => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (step) open((i + step + buttons.length) % buttons.length, true);
        });
    });
    open(Math.max(0, trainings.findIndex(t => "#" + t.key === location.hash)));
});

// ---------------------------------------------------------------------------------------------------------------
// One training's panel
// ---------------------------------------------------------------------------------------------------------------
function drawTraining(panel, training, sessions, text) {
    panel.append(el("p", { class: "training__about" }, training.text));
    if (!sessions.length) {
        panel.append(el("p", { class: "trainings__status" }, text.empty));
        return;
    }
    const start = time(sessions[0]), end = time(sessions.at(-1));
    const firstWeek = sessions.filter(s => time(s) < start + 7 * DAY);
    const latestWeek = sessions.filter(s => time(s) > end - 7 * DAY);
    const errorRate = list => (sum(list, s => s.errors_made) ? sum(list, s => s.errors_caught) / sum(list, s => s.errors_made) : null);

    panel.append(el("p", { class: "training__summary" }, fill(text.summary, {
        count: sessions.length, time: duration(sum(sessions, s => s.duration_seconds)), date: shortDate(sessions[0]),
    })));

    // Stat tiles: latest week, with the first week underneath
    const tiles = [
        { label: text.sessions, now: latestWeek.length, then: firstWeek.length, better: "higher" },
        { label: text.avg_score, now: round(mean(latestWeek, s => s.score)), then: round(mean(firstWeek, s => s.score)), better: "higher" },
        { label: text.errors_per_session, now: round(mean(latestWeek, s => s.errors_made), 1),
          then: round(mean(firstWeek, s => s.errors_made), 1), better: "lower" },
        { label: text.self_catch, now: round(100 * errorRate(latestWeek)), then: round(100 * errorRate(firstWeek)),
          unit: "%", better: "higher" },
    ];
    panel.append(el("h2", { class: "training__kicker" }, text.kpi_heading), el("div", { class: "training-stats" },
        ...tiles.map(tile => {
            const improved = tile.now !== tile.then && (tile.now > tile.then) === (tile.better === "higher");
            const arrow = tile.now === tile.then ? null : icon(`fa-solid fa-arrow-${tile.now > tile.then ? "up" : "down"}`);
            return el("div", { class: "training-stat" },
                el("span", { class: "training-stat__label" }, tile.label),
                el("span", { class: "training-stat__value" }, tile.now ?? "—", tile.unit && tile.now != null ? el("small", {}, tile.unit) : null),
                el("span", { class: `training-stat__note${improved ? " is-better" : ""}` }, arrow,
                    fill(text.from_first_week, { value: tile.then == null ? "—" : tile.then + (tile.unit || "") })));
        })));

    // Score and errors per session, side by side
    const scoreBox = chartBox();
    const errorsBox = chartBox();
    panel.append(el("div", { class: "training__grid" },
        el("div", { class: "hub-box" }, el("h3", { class: "hub-card__title" }, text.score_heading), scoreBox.node),
        el("div", { class: "hub-box" },
            el("div", { class: "training__chart-head" },
                el("h3", { class: "hub-card__title" }, text.errors_heading),
                legend([["caught", text.errors_caught_label], ["flagged", text.errors_flagged_label]])),
            errorsBox.node)));
    whenSized(scoreBox, width => lineChart(scoreBox, width, sessions, {
        value: s => s.score, domain: [0, 100], ticks: [0, 25, 50, 75, 100], labelLast: true,
        tip: s => [longDate(s), s.scenario, `${text.table_score}: ${s.score}`],
    }));
    whenSized(errorsBox, width => errorBars(errorsBox, width, sessions, {
        tip: s => [longDate(s), `${text.errors_caught_label}: ${s.errors_caught}`,
            `${text.errors_flagged_label}: ${s.errors_made - s.errors_caught}`],
    }));

    // Where the errors were: average per session of each error type, first week against latest week
    const types = Object.entries(training.errors || {});
    const perSession = (list, key) => mean(list, s => s.errors?.[key] || 0) || 0;
    const rows = types.map(([key, label]) => ({ label, then: perSession(firstWeek, key), now: perSession(latestWeek, key) }));
    const top = Math.max(0.1, ...rows.flatMap(r => [r.then, r.now]));
    panel.append(el("div", { class: "hub-box training__types" },
        el("div", { class: "training__chart-head" },
            el("div", {},
                el("h3", { class: "hub-card__title" }, text.error_types_heading),
                el("p", { class: "training__note" }, text.error_types_note)),
            legend([["first", text.first_week], ["latest", text.latest_week]])),
        el("div", { class: "training-types" }, ...rows.map(row => el("div", { class: "training-types__row" },
            el("span", { class: "training-types__label" }, row.label),
            el("span", { class: "training-types__bars" }, ...[["first", row.then], ["latest", row.now]].map(([kind, value]) =>
                el("span", { class: "training-types__bar-row" },
                    el("span", { class: `training-types__bar is-${kind}`, style: { width: `${(100 * value) / top}%` } }),
                    el("span", { class: "training-types__value" }, round(value, 1))))))))));

    // Skill measures: one small chart each, with the target as a band
    panel.append(el("h2", { class: "training__kicker" }, text.skills_heading));
    const skills = el("div", { class: "training-skills" });
    panel.append(skills);
    (training.metrics || []).forEach(metric => {
        const values = sessions.map(s => s.metrics?.[metric.key]).filter(v => v != null);
        if (!values.length) return;
        const target = metric.target || [];
        const latest = values.at(-1);
        const onTarget = target.length === 2 && latest >= target[0] && latest <= target[1];
        const then = round(mean(firstWeek, s => s.metrics?.[metric.key] ?? 0));
        const box = chartBox("is-compact");
        const low = Math.min(...values, target[0] ?? Infinity), high = Math.max(...values, target[1] ?? -Infinity);
        const pad = (high - low) * 0.12 || 1;
        const domain = [Math.max(0, low - pad), metric.unit === "%" ? Math.min(100, high + pad) : high + pad];
        skills.append(el("div", { class: "training-skill" },
            el("span", { class: "training-stat__label" }, metric.label),
            el("span", { class: "training-skill__value" }, String(latest), el("small", {}, metric.unit),
                onTarget ? el("span", { class: "training-skill__ok" }, icon("fa-solid fa-circle-check"), text.target) : null),
            box.node,
            el("span", { class: "training-stat__note" },
                `${text.target}: ${target.join("–")}${metric.unit} · `, fill(text.from_first_week, { value: then + metric.unit }))));
        whenSized(box, width => lineChart(box, width, sessions, {
            value: s => s.metrics?.[metric.key], domain, target, compact: true,
            tip: s => [longDate(s), `${metric.label}: ${s.metrics?.[metric.key]}${metric.unit}`],
        }));
    });

    // Every session, newest first (also the table view of the charts)
    panel.append(el("div", { class: "hub-box training__table" },
        el("h3", { class: "hub-card__title" }, text.sessions_heading),
        el("div", { class: "training-table__scroll" }, el("table", { class: "training-table" },
            el("thead", {}, el("tr", {}, ...[text.table_date, text.table_scenario, text.table_score, text.table_errors,
                text.table_steps, text.table_prompts, text.table_duration].map(h => el("th", { scope: "col" }, h)))),
            el("tbody", {}, ...[...sessions].reverse().map(s => el("tr", {},
                el("td", {}, longDate(s)),
                el("td", {}, s.scenario),
                el("td", { class: "is-number" }, s.score),
                el("td", { class: "is-number" }, `${s.errors_made} (${s.errors_caught})`),
                el("td", { class: "is-number" }, `${s.steps_done}/${s.steps_total}`),
                el("td", { class: "is-number" }, s.ai_prompts),
                el("td", { class: "is-number" }, duration(s.duration_seconds)))))))));
}

// ---------------------------------------------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------------------------------------------

// A chart's holder: the SVG plus one tooltip that follows the pointer
function chartBox(modifier = "") {
    const tip = el("div", { class: "tchart__tip", role: "presentation", hidden: "" });
    const node = el("div", { class: `tchart ${modifier}`.trim() }, tip);
    return { node, tip };
}

// Draw now and again whenever the box changes width (tabs start hidden at width 0)
function whenSized(box, draw) {
    let last = 0;
    new ResizeObserver(([entry]) => {
        const width = Math.floor(entry.contentRect.width);
        if (width && width !== last) { last = width; draw(width); }
    }).observe(box.node);
}

function legend(items) {
    return el("ul", { class: "tchart-legend" }, ...items.map(([kind, label]) =>
        el("li", {}, el("span", { class: `tchart-legend__swatch is-${kind}`, "aria-hidden": "true" }), label)));
}

function showTip(box, lines, x, y, width) {
    const { tip } = box;
    tip.replaceChildren(...lines.map((line, i) => el(i ? "span" : "strong", {}, line)));
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(Math.max(x, half), width - half)}px`;
    tip.style.top = `${y}px`;
}

// Every session in order along x, with invisible columns wider than the marks for hovering
function columns(box, sessions, scaleX, height, width, onEnter) {
    const step = sessions.length > 1 ? scaleX(1) - scaleX(0) : width;
    return sessions.map((s, i) => {
        const hit = svg("rect", { class: "tchart__hit", x: scaleX(i) - step / 2, y: 0, width: step, height });
        hit.addEventListener("pointerenter", () => onEnter(s, i));
        return hit;
    });
}

function dateLabels(sessions, scaleX, y, width) {
    const most = Math.max(2, Math.floor(width / 80));
    const every = Math.ceil(sessions.length / most);
    const lastX = scaleX(sessions.length - 1);
    return sessions.map((s, i) => (i === sessions.length - 1 || (i % every === 0 && lastX - scaleX(i) >= 64))
        ? svg("text", { class: "tchart__axis", x: scaleX(i), y, "text-anchor": "middle" }, shortDate(s)) : null);
}

// Line with a dot per session. compact = a small chart with no axes (skill measures)
function lineChart(box, width, sessions, { value, domain, ticks = [], target, compact, labelLast, tip }) {
    const height = compact ? 72 : 240;
    const pad = compact ? { t: 8, r: 8, b: 8, l: 8 } : { t: 14, r: 30, b: 30, l: 34 };
    const x = i => pad.l + (sessions.length > 1 ? (i * (width - pad.l - pad.r)) / (sessions.length - 1) : (width - pad.l - pad.r) / 2);
    const y = v => pad.t + (1 - (v - domain[0]) / (domain[1] - domain[0])) * (height - pad.t - pad.b);
    const clamp = v => Math.min(domain[1], Math.max(domain[0], v));
    const points = sessions.map((s, i) => ({ s, i, v: value(s) })).filter(p => p.v != null);

    const band = target?.length === 2
        ? svg("rect", { class: "tchart__target", x: pad.l, width: width - pad.l - pad.r,
            y: y(clamp(target[1])), height: Math.max(0, y(clamp(target[0])) - y(clamp(target[1]))) })
        : null;
    const grid = ticks.map(t => [
        svg("line", { class: "tchart__grid", x1: pad.l, x2: width - pad.r, y1: y(t), y2: y(t) }),
        svg("text", { class: "tchart__axis", x: pad.l - 8, y: y(t), "text-anchor": "end", "dominant-baseline": "middle" }, String(t)),
    ]);
    const line = svg("path", { class: "tchart__line", d: points.map((p, k) => `${k ? "L" : "M"}${x(p.i)},${y(p.v)}`).join("") });
    const dots = points.map(p => svg("circle", { class: "tchart__dot", cx: x(p.i), cy: y(p.v), r: compact ? 3 : 4 }));
    const last = points.at(-1);
    const lastLabel = labelLast && last
        ? svg("text", { class: "tchart__value", x: x(last.i) + 10, y: y(last.v), "dominant-baseline": "middle" }, String(last.v))
        : null;
    const cursor = svg("line", { class: "tchart__cursor", y1: pad.t, y2: height - pad.b, visibility: "hidden" });

    const chart = svg("svg", { class: "tchart__svg", width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" },
        band, grid, cursor, line, dots, lastLabel,
        compact ? null : dateLabels(sessions, x, height - 8, width),
        columns(box, sessions, x, height, width, (s, i) => {
            const k = points.findIndex(p => p.i === i);
            dots.forEach((dot, j) => dot.classList.toggle("is-active", j === k));
            cursor.setAttribute("x1", x(i)); cursor.setAttribute("x2", x(i)); cursor.setAttribute("visibility", "visible");
            showTip(box, tip(s), x(i), k >= 0 ? y(points[k].v) : pad.t, width);
        }));
    chart.addEventListener("pointerleave", () => {
        box.tip.hidden = true;
        cursor.setAttribute("visibility", "hidden");
        dots.forEach(dot => dot.classList.remove("is-active"));
    });
    box.node.querySelector("svg")?.remove();
    box.node.prepend(chart);
}

// A bar per session: errors caught by the trainee at the bottom, the ones the AI flagged on top
function errorBars(box, width, sessions, { tip }) {
    const height = 240;
    const pad = { t: 14, r: 10, b: 30, l: 34 };
    const peak = Math.max(2, ...sessions.map(s => s.errors_made));
    const top = Math.ceil(peak / 2) * 2;
    const slot = (width - pad.l - pad.r) / sessions.length;
    const x = i => pad.l + slot * (i + 0.5);
    const y = v => pad.t + (1 - v / top) * (height - pad.t - pad.b);
    const barWidth = Math.max(6, Math.min(26, slot * 0.62));
    const GAP = 2;

    // Flat bottom (lifted by a 2px gap when it sits on another segment), 4px rounded top when it ends the bar
    const bar = (cx, from, to, rounded, cls) => {
        const left = cx - barWidth / 2, right = cx + barWidth / 2, yTop = y(to), yBottom = y(from) - (from ? GAP : 0);
        const r = rounded ? Math.min(4, barWidth / 2, yBottom - yTop) : 0;
        return svg("path", { class: cls, d: `M${left},${yBottom}V${yTop + r}Q${left},${yTop} ${left + r},${yTop}H${right - r}Q${right},${yTop} ${right},${yTop + r}V${yBottom}Z` });
    };
    const bars = sessions.map((s, i) => {
        const caught = s.errors_caught, flagged = s.errors_made - s.errors_caught;
        const group = svg("g", { class: "tchart__bar" });
        if (caught) group.append(bar(x(i), 0, caught, !flagged, "tchart__seg is-caught"));
        if (flagged) group.append(bar(x(i), caught, s.errors_made, true, "tchart__seg is-flagged"));
        return group;
    });
    const ticks = [0, top / 2, top];
    const chart = svg("svg", { class: "tchart__svg", width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" },
        ticks.map(t => [
            svg("line", { class: "tchart__grid", x1: pad.l, x2: width - pad.r, y1: y(t), y2: y(t) }),
            svg("text", { class: "tchart__axis", x: pad.l - 8, y: y(t), "text-anchor": "end", "dominant-baseline": "middle" }, String(t)),
        ]),
        bars, dateLabels(sessions, x, height - 8, width),
        columns(box, sessions, x, height, width, (s, i) => {
            bars.forEach((b, j) => b.classList.toggle("is-dim", j !== i));
            showTip(box, tip(s), x(i), y(s.errors_made), width);
        }));
    chart.addEventListener("pointerleave", () => {
        box.tip.hidden = true;
        bars.forEach(b => b.classList.remove("is-dim"));
    });
    box.node.querySelector("svg")?.remove();
    box.node.prepend(chart);
}
