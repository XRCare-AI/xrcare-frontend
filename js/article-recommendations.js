import { apiRequest } from './api/config.js';
import { siteURL, el } from './site.js';
import { currentUser } from './account.js';

// Logged out: nothing. Logged in without survey answers: a prompt. Otherwise: articles picked from the survey.
async function recommendationsFor(limit, excludeSlug) {
    const user = await currentUser();
    if (!user) return { state: 'hidden' };
    if (!Object.keys(user.survey || {}).length) return { state: 'prompt' };
    // Ask for one extra so the article being read can be dropped
    const items = (await apiRequest(`/api/articles/recommended?limit=${limit + 1}`))
        .filter(a => a.slug !== excludeSlug).slice(0, limit);
    return items.length ? { state: 'items', items } : { state: 'hidden' };
}

const prefsLink = () => el('a', { class: 'articles__help-link', href: siteURL('/welcome/') }, 'Update your preferences');

// Explore page: a section built from the articles grid's own card builder (passed in as `card` from articles.js)
export function recommendedRow(card, { limit = 3 } = {}) {
    const title = el('h3', { class: 'article-recommended__title', id: 'recommended-title' });
    const body = el('div', { class: 'article-recommended__body' });
    const section = el('section', { class: 'article-recommended article-recommended--panel', hidden: '', 'aria-labelledby': 'recommended-title' }, title, body);
    recommendationsFor(limit).then(({ state, items }) => {
        if (state === 'hidden') return;
        if (state === 'prompt') {
            title.textContent = 'Get articles picked for you';
            body.replaceChildren(el('div', { class: 'article-recommended__prompt' },
                el('p', {}, 'Answer a short survey and we’ll suggest what to read first.'),
                el('a', { class: 'pill-button', href: siteURL('/welcome/') }, 'Take the 1-minute survey')));
        } else {
            title.textContent = 'Recommended for you';
            // Index 1, so none of them is drawn as the "featured" first card
            body.replaceChildren(el('div', { class: 'articles__grid' }, ...items.map(a => card(a, 1))), prefsLink());
        }
        section.hidden = false;
    }).catch(() => {});   // optional feature: a failure just leaves the section hidden
    return section;
}

// Article page (optional): fills the [data-recommended] section with cards like the Newer/Older ones
export async function mountRecommendations(section, { hrefFor, excludeSlug, limit = 3 }) {
    if (!section) return;
    const title = section.querySelector('[data-recommended-title]');
    const list = section.querySelector('[data-recommended-list]');
    try {
        const { state, items } = await recommendationsFor(limit, excludeSlug);
        if (state === 'hidden') return;
        if (state === 'prompt') {
            title.textContent = 'Get articles picked for you';
            list.replaceChildren(el('a', { class: 'pill-button', href: siteURL('/welcome/') }, 'Take the 1-minute survey'));
        } else {
            title.textContent = 'More for you';
            list.replaceChildren(...items.map(a =>
                el('a', { class: 'post-nav__link', href: hrefFor(a.slug) },
                    el('span', { class: 'post-nav__bg', style: { backgroundImage: a.image ? `url("${siteURL(a.image)}")` : '' } }),
                    el('h3', {},
                        el('span', { class: 'post-nav__label' }, (a.categories || []).map(c => c.name).join(' · ') || 'Recommended'),
                        el('span', { class: 'post-nav__title' }, a.title)))), prefsLink());
        }
        section.hidden = false;
    } catch { /* optional feature */ }
}