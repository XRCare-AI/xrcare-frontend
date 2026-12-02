import { apiRequest } from './api/config.js';

// AI keys tab on the Preferences page: save or remove your own Gemini/Groq key for the chat assistant.
// Display only: the backend (api/ai_keys.py, model/api_keys.py) checks, encrypts and stores keys, and only ever
// answers WHETHER a key is saved ({storage_available, gemini: true|false, groq: true|false}), never the key.
// js/preferences.js handles logging in and the tabs; these inputs have no name, so its form ignores them.

document.addEventListener("DOMContentLoaded", async () => {
    const panel = document.querySelector("[data-ai-keys]");
    if (!panel) return;
    const boxes = [...panel.querySelectorAll("[data-provider]")];

    const say = (box, text, isError = false) => {
        const status = box.querySelector("[data-key-status]");
        status.textContent = text || "";
        status.classList.toggle("is-error", Boolean(isError));
    };

    // Show what the backend says is saved
    function show(status) {
        panel.querySelector("[data-keys-unavailable]").hidden = status.storage_available;
        boxes.forEach(box => {
            const saved = Boolean(status[box.dataset.provider]);
            const state = box.querySelector("[data-key-state]");
            state.textContent = saved ? "Key saved" : "No key saved";
            state.classList.toggle("is-saved", saved);
            box.querySelector("[data-key-remove]").hidden = !saved;
            box.querySelector("[data-key-save]").disabled = !status.storage_available;
            box.querySelector("[data-key-input]").disabled = !status.storage_available;
        });
    }

    async function save(box) {
        const input = box.querySelector("[data-key-input]");
        const key = input.value.trim();
        if (!key) {
            say(box, "Paste your key first.", true);
            input.focus();
            return;
        }
        const button = box.querySelector("[data-key-save]");
        button.disabled = true;
        say(box, "Checking the key...");
        try {
            show(await apiRequest("/api/user/ai-keys", "PUT", { provider: box.dataset.provider, key }));
            input.value = "";   // don't leave the key sitting in the page
            say(box, "Saved. The assistant will use this key first.");
        } catch (error) {
            say(box, error.message, true);
        }
        button.disabled = false;
    }

    async function remove(box) {
        if (!confirm("Remove this key from XRCare? The assistant will use XRCare's keys instead.")) return;
        try {
            show(await apiRequest("/api/user/ai-keys", "DELETE", { provider: box.dataset.provider }));
            say(box, "Removed. You can also delete the key in your provider account.");
        } catch (error) {
            say(box, error.message, true);
        }
    }

    boxes.forEach(box => {
        box.querySelector("[data-key-save]").addEventListener("click", () => save(box));
        box.querySelector("[data-key-remove]").addEventListener("click", () => remove(box));
        // Enter would otherwise submit the whole Preferences form; here it means "Save key"
        box.querySelector("[data-key-input]").addEventListener("keydown", event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            save(box);
        });
    });

    try {
        show(await apiRequest("/api/user/ai-keys"));
    } catch {
        // Not logged in (js/preferences.js sends the visitor to Log in) or the backend is down: nothing to show
    }
});
