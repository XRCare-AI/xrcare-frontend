import { apiRequest } from './api/config.js';
import { currentUser } from './account.js';
import { el, siteURL } from './site.js';
import { visibleMessages } from './dm/filter.js';

const state = {
    conversations: [], selected: null, userSearchTimer: null, viewerId: null,
    messages: [], searchText: '', unreadOnly: false, pollTimer: null, lastMessageAt: null,
};
const root = document.querySelector('[data-messages]');
const list = root?.querySelector('[data-conversation-list]');
const feed = root?.querySelector('[data-message-feed]');
const title = root?.querySelector('[data-thread-title]');
const composer = root?.querySelector('[data-composer]');
const status = root?.querySelector('[data-message-status]');

document.addEventListener('DOMContentLoaded', async () => {
    if (!root) return;
    const user = await currentUser();
    if (!user) {
        location.href = `${siteURL('/login/')}?next=${encodeURIComponent(location.pathname)}`;
        return;
    }
    state.viewerId = user.id;
    root.querySelector('[data-refresh]').addEventListener('click', loadConversations);
    root.querySelector('[data-user-search]').addEventListener('input', searchUsers);
    root.querySelector('[data-message-filter]').addEventListener('input', updateFilter);
    root.querySelector('[data-unread-filter]').addEventListener('change', updateFilter);
    composer.addEventListener('submit', sendMessage);
    await loadConversations();
});

async function loadConversations() {
    try {
        state.conversations = await apiRequest('/api/dm/conversations');
        renderConversations();
        if (state.selected) {
            const refreshed = state.conversations.find(item => item.id === state.selected.id);
            if (refreshed) selectConversation(refreshed);
        }
    } catch (error) {
        say(error.message, true);
        list.replaceChildren(el('p', { class: 'messages__muted' }, error.message));
    }
}

function renderConversations() {
    list.replaceChildren(...(state.conversations.length ? state.conversations.map(conversationButton) : [
        el('p', { class: 'messages__muted' }, 'No conversations yet. Find a user above to start one.')
    ]));
}

function conversationButton(conversation) {
    const other = conversation.other_user;
    const preview = conversation.last_message?.body || 'No messages yet';
    const button = el('button', { type: 'button', class: `messages__conversation${state.selected?.id === conversation.id ? ' is-selected' : ''}` },
        el('span', { class: 'messages__avatar', 'aria-hidden': 'true' }, initials(other?.name)),
        el('span', { class: 'messages__conversation-copy' },
            el('strong', {}, other?.name || 'Unknown user'),
            el('span', { class: 'messages__preview' }, preview)),
        conversation.unread_count ? el('span', { class: 'messages__unread' }, String(conversation.unread_count)) : null);
    button.addEventListener('click', () => selectConversation(conversation));
    return button;
}

async function selectConversation(conversation) {
    stopPolling();
    state.selected = conversation;
    state.lastMessageAt = null;
    title.textContent = conversation.other_user?.name || 'Conversation';
    composer.hidden = false;
    renderConversations();
    feed.replaceChildren(el('p', { class: 'messages__muted' }, 'Loading messages…'));
    try {
        const messages = await apiRequest(`/api/dm/conversations/${conversation.id}/messages`);
        state.messages = messages;
        state.lastMessageAt = messages.at(-1)?.sent_at || null;
        conversation.unread_count = 0;
        renderMessages();
        renderConversations();
        await apiRequest(`/api/dm/conversations/${conversation.id}/read`, 'POST').catch(error => say(error.message, true));
        state.messages = state.messages.map(message => ({ ...message, read_at: message.read_at || new Date().toISOString() }));
        renderMessages();
        startPolling();
    } catch (error) {
        say(error.message, true);
        feed.replaceChildren(el('p', { class: 'messages__empty' }, error.message));
    }
}

function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
        const uid = state.selected?.other_user?.uid;
        if (!uid) return;
        try {
            const query = state.lastMessageAt ? `&since=${encodeURIComponent(state.lastMessageAt)}` : '';
            const result = await apiRequest(`/api/chat/messages?friend_uid=${encodeURIComponent(uid)}${query}`);
            const incoming = (result.messages || []).map(message => ({
                id: message.id,
                sender_id: message.sender_uid === uid ? state.selected.other_user.id : state.viewerId,
                recipient_id: message.sender_uid === uid ? state.viewerId : state.selected.other_user.id,
                body: message.text,
                sent_at: message.created_at,
                read_at: message.sender_uid === uid ? null : new Date().toISOString(),
            }));
            const known = new Set(state.messages.map(message => message.id));
            const additions = incoming.filter(message => !known.has(message.id));
            if (!additions.length) return;
            state.messages = [...state.messages, ...additions];
            state.lastMessageAt = additions.at(-1).sent_at;
            renderMessages();
            await apiRequest(`/api/dm/conversations/${state.selected.id}/read`, 'POST');
            await loadConversations();
        } catch (error) {
            // A temporary polling failure should not interrupt composing a message.
            console.debug('DM refresh failed', error);
        }
    }, 3000);
}

function stopPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = null;
}

function renderMessages() {
    const messages = visibleMessages(state.messages, state.viewerId, state.searchText, state.unreadOnly);
    feed.replaceChildren(...(messages.length ? messages.map(message => {
        const mine = message.sender_id === state.viewerId;
        return el('article', { class: `messages__bubble${mine ? ' is-mine' : ''}` },
            el('p', {}, message.body),
            el('time', {}, formatTime(message.sent_at)));
    }) : [el('p', { class: 'messages__empty' }, 'No messages yet. Say hello!')]));
    feed.scrollTop = feed.scrollHeight;
}

function updateFilter(event) {
    if (event.target.matches('[data-message-filter]')) state.searchText = event.target.value;
    if (event.target.matches('[data-unread-filter]')) state.unreadOnly = event.target.checked;
    renderMessages();
}

async function searchUsers(event) {
    clearTimeout(state.userSearchTimer);
    const query = event.target.value.trim();
    if (!query) { root.querySelector('[data-user-results]').replaceChildren(); return; }
    state.userSearchTimer = setTimeout(async () => {
        try {
            const users = await apiRequest(`/api/dm/users?q=${encodeURIComponent(query)}`);
            const results = root.querySelector('[data-user-results]');
            results.replaceChildren(...(users.length ? users.map(user => el('button', { type: 'button', class: 'messages__user-result' },
                el('span', { class: 'messages__avatar' }, initials(user.name)),
                el('span', {}, `${user.name} (@${user.uid})`))) : [el('p', { class: 'messages__muted' }, 'No users found.')]));
            results.querySelectorAll('button').forEach((button, index) => button.addEventListener('click', () => startConversation(users[index])));
        } catch (error) { say(error.message, true); }
    }, 250);
}

async function startConversation(user) {
    try {
        const conversation = await apiRequest('/api/dm/conversations', 'POST', { recipient_id: user.id });
        root.querySelector('[data-user-search]').value = '';
        root.querySelector('[data-user-results]').replaceChildren();
        await loadConversations();
        selectConversation(state.conversations.find(item => item.id === conversation.id) || conversation);
    } catch (error) { say(error.message, true); }
}

async function sendMessage(event) {
    event.preventDefault();
    if (!state.selected) return;
    const input = composer.querySelector('textarea');
    const body = input.value.trim();
    if (!body) return;
    const button = composer.querySelector('button');
    button.disabled = true;
    try {
        await apiRequest(`/api/dm/conversations/${state.selected.id}/messages`, 'POST', { body });
        input.value = '';
        await selectConversation(state.selected);
        await loadConversations();
    } catch (error) { say(error.message, true); }
    finally { button.disabled = false; }
}

function say(message, isError = false) {
    status.textContent = message || '';
    status.classList.toggle('is-error', isError);
}

function initials(name = '?') {
    return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}

function formatTime(value) {
    return value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
}
