class SessionManager {
    static storageKey = 'text_bilingual_sessions';

    constructor({ readForm, loadForm, markFormSaved, announce }) {
        const byId = id => document.getElementById(id);
        this.readForm = readForm;
        this.loadForm = loadForm;
        this.markFormSaved = markFormSaved;
        this.announce = announce;
        this.saveDialog = byId('save-modal');
        this.loadDialog = byId('load-modal');
        this.name = byId('session-name-input');
        this.saveError = byId('save-session-error');
        this.list = byId('session-list');

        byId('save-session-btn').addEventListener('click', () => {
            this.name.value = '';
            this.saveError.textContent = '';
            this.saveDialog.showModal();
        });
        byId('load-session-btn').addEventListener('click', () => {
            this.render();
            this.loadDialog.showModal();
        });
        for (const id of ['close-save-btn', 'cancel-save-btn']) {
            byId(id).addEventListener('click', () => this.saveDialog.close());
        }
        byId('close-load-btn').addEventListener('click', () => this.loadDialog.close());
        this.name.addEventListener('input', () => { this.saveError.textContent = ''; });
        byId('save-session-form').addEventListener('submit', event => {
            event.preventDefault();
            this.save();
        });
        for (const dialog of [this.saveDialog, this.loadDialog]) {
            dialog.addEventListener('click', event => {
                if (event.target === dialog) dialog.close();
            });
        }
    }

    setTranslations(t, locale) {
        this.t = t;
        this.locale = locale;
        if (this.loadDialog.open) this.render();
    }

    read() {
        const data = JSON.parse(localStorage.getItem(SessionManager.storageKey) ?? '{}');
        return new Map(Object.entries(data ?? {}).filter(([, session]) =>
            session && typeof session === 'object' && !Array.isArray(session)));
    }

    write(sessions) {
        localStorage.setItem(SessionManager.storageKey, JSON.stringify(Object.fromEntries(sessions)));
    }

    save() {
        const name = this.name.value.trim();
        if (!name) {
            this.saveError.textContent = this.t.sessionNameRequired;
            this.name.focus();
            return;
        }
        try {
            const sessions = this.read();
            if (sessions.has(name) && !window.confirm(this.t.sessionOverwrite(name))) return;
            sessions.set(name, { ...this.readForm(), timestamp: Date.now() });
            this.write(sessions);
        } catch {
            this.saveError.textContent = this.t.storageError;
            return;
        }
        this.saveDialog.close();
        this.markFormSaved();
        this.announce(this.t.sessionSaved(name));
    }

    render() {
        this.list.replaceChildren();
        let sessions;
        try {
            sessions = this.read();
        } catch {
            this.showListMessage(this.t.storageError);
            return;
        }
        if (!sessions.size) {
            this.showListMessage(this.t.sessionEmpty);
            return;
        }
        const entries = [...sessions].sort(([, left], [, right]) => (right.timestamp || 0) - (left.timestamp || 0));
        const dateFormat = new Intl.DateTimeFormat(this.locale, { dateStyle: 'medium', timeStyle: 'short' });
        for (const [name, session] of entries) {
            const row = document.createElement('div');
            row.className = 'session-item';
            const load = document.createElement('button');
            load.type = 'button';
            load.className = 'session-info';
            const details = document.createElement('span');
            details.className = 'session-details';
            const title = document.createElement('span');
            title.className = 'session-name';
            title.textContent = name;
            details.append(title);
            const date = new Date(session.timestamp);
            if (session.timestamp && Number.isFinite(date.getTime())) {
                const time = document.createElement('time');
                time.className = 'session-date';
                time.dateTime = date.toISOString();
                time.textContent = dateFormat.format(date);
                details.append(time);
            }
            load.append(details);
            load.addEventListener('click', () => {
                if (!this.loadForm(session)) return;
                this.loadDialog.close();
                this.announce(this.t.sessionLoaded(name));
            });
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'session-delete';
            remove.textContent = this.t.sessionDelete;
            remove.setAttribute('aria-label', this.t.sessionDeleteLabel(name));
            remove.addEventListener('click', () => this.remove(name, row));
            row.append(load, remove);
            this.list.append(row);
        }
    }

    showListMessage(message) {
        const status = document.createElement('p');
        status.className = 'empty-state';
        status.textContent = message;
        this.list.append(status);
    }

    remove(name, row) {
        if (!window.confirm(this.t.sessionDeleteConfirm(name))) return;
        const index = Array.from(this.list.children).indexOf(row);
        try {
            const sessions = this.read();
            sessions.delete(name);
            this.write(sessions);
        } catch {
            this.showListMessage(this.t.storageError);
            return;
        }
        this.render();
        const next = this.list.children[Math.min(index, this.list.children.length - 1)]?.querySelector('button');
        (next ?? document.getElementById('close-load-btn')).focus();
    }
}
