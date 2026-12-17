// CPT splinter: filter one conversation's message collection for the viewer.
// The procedure is reusable for any number of messages and keeps the UI free
// from message-specific conditionals.
export function visibleMessages(messages, viewerId, searchText = '', unreadOnly = false) {
    const visible = [];
    const search = searchText.trim().toLowerCase();

    for (const message of messages) {
        const belongsToViewer = message.sender_id === viewerId || message.recipient_id === viewerId;
        const matchesReadFilter = !unreadOnly || message.read_at == null;
        const matchesSearch = !search || message.body.toLowerCase().includes(search);
        if (belongsToViewer && matchesReadFilter && matchesSearch) visible.push(message);
    }
    return visible;
}
