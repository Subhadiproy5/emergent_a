// =====================================================
// Briefly — Frontend
// =====================================================
let loginWidget = null, registerWidget = null;
let recaptchaSiteKey = null;

async function fetchConfigAndRenderRecaptcha() {
    try {
        const r = await fetch('/api/config');
        const cfg = await r.json();
        recaptchaSiteKey = cfg.recaptcha_site_key;
        document.getElementById('loginRecaptcha').setAttribute('data-sitekey', recaptchaSiteKey);
        document.getElementById('registerRecaptcha').setAttribute('data-sitekey', recaptchaSiteKey);
    } catch (e) { console.warn('No config endpoint, recaptcha may not load', e); }
}

window.onload = function () {
    // Wait briefly for site key to be injected then render
    const tryRender = () => {
        if (window.grecaptcha && document.getElementById('loginRecaptcha').dataset.sitekey) {
            try { loginWidget = grecaptcha.render('loginRecaptcha'); } catch (e) {}
            try { registerWidget = grecaptcha.render('registerRecaptcha'); } catch (e) {}
        } else {
            setTimeout(tryRender, 200);
        }
    };
    fetchConfigAndRenderRecaptcha().then(tryRender);
};

class ChatApp {
    constructor() {
        this.chatContainer = document.getElementById('chatContainer');
        this.messageInput = document.getElementById('messageInput');
        this.sendBtn = document.getElementById('sendBtn');
        this.composerWrap = document.querySelector('.composer-wrap');
        this.errorToast = new bootstrap.Toast(document.getElementById('errorToast'));
        this.errorToastMessage = document.getElementById('errorToastMessage');
        this.authModal = new bootstrap.Modal(document.getElementById('authModal'));
        this.settingsModal = new bootstrap.Modal(document.getElementById('settingsModal'));

        this.conversationsList = document.getElementById('conversationsList');
        this.usernameDisplay = document.getElementById('username');
        this.dropdownUsername = document.getElementById('dropdownUsername');
        this.profileDropdown = document.getElementById('profileDropdown');

        this.chatLimitSection = document.getElementById('chatLimitSection');
        this.chatLimitBar = document.getElementById('chatLimitBar');
        this.chatLimitText = document.getElementById('chatLimitText');

        // Views
        this.chatView = document.getElementById('chatView');
        this.analyzerView = document.getElementById('documentAnalyzerView');
        this.makerView = document.getElementById('documentMakerView');

        // Maker state
        this.makerState = { type: null, format: 'pdf', types: {}, formats: [] };

        this.isLoading = false;
        this.currentConversationId = null;
        this.isLoggedIn = false;
        this.userProfile = null;
        this.freeChatLimit = 5;
        this.currentDocument = null;

        this.initEventListeners();
        this.checkAuthStatus();
        this.updateChatLimitDisplay();
    }

    initEventListeners() {
        document.getElementById('loginForm').addEventListener('submit', e => { e.preventDefault(); this.handleLogin(); });
        document.getElementById('registerForm').addEventListener('submit', e => { e.preventDefault(); this.handleRegister(); });

        document.getElementById('profileBtn').addEventListener('click', e => { e.stopPropagation(); this.toggleProfileDropdown(); });
        document.addEventListener('click', () => { this.profileDropdown.style.display = 'none'; });

        document.getElementById('settingsBtn').addEventListener('click', e => { e.preventDefault(); this.profileDropdown.style.display = 'none'; this.openSettingsModal(); });
        document.getElementById('dropdownLogoutBtn').addEventListener('click', e => { e.preventDefault(); this.handleLogout(); });
        document.getElementById('sidebarLogoutBtn').addEventListener('click', () => this.handleLogout());
        document.getElementById('sidebarLoginBtn').addEventListener('click', () => this.authModal.show());

        document.getElementById('profileForm').addEventListener('submit', e => { e.preventDefault(); this.handleProfileUpdate(); });
        document.getElementById('passwordForm').addEventListener('submit', e => { e.preventDefault(); this.handlePasswordChange(); });

        // Nav switching
        document.getElementById('navChat').addEventListener('click', () => this.showChatView());
        document.getElementById('navAnalyzer').addEventListener('click', () => {
            if (!this.isLoggedIn) { this.showError('Please login to use Document Analyzer'); this.authModal.show(); return; }
            this.showAnalyzerView();
        });
        document.getElementById('navMaker').addEventListener('click', () => {
            if (!this.isLoggedIn) { this.showError('Please login to use Document Maker'); this.authModal.show(); return; }
            this.showMakerView();
        });

        // Analyzer
        document.getElementById('docAnalyzerUploadForm').addEventListener('submit', e => { e.preventDefault(); this.handleAnalyzerUpload(); });
        document.getElementById('backToUpload').addEventListener('click', () => this.showAnalyzerUpload());
        document.getElementById('docAnalyzerSearch').addEventListener('input', e => this.searchAnalyzerContent(e.target.value));
        document.getElementById('docAnalyzerChatInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendAnalyzerChat(); } });
        document.getElementById('docAnalyzerSendBtn').addEventListener('click', () => this.sendAnalyzerChat());

        // Maker
        document.getElementById('generateDocBtn').addEventListener('click', () => this.generateDocument());

        // New chat — auto creates without naming, opens fresh blank state
        document.getElementById('newChatBtn').addEventListener('click', () => this.startNewChat());

        // Mobile sidebar
        document.getElementById('toggleSidebar')?.addEventListener('click', () => this.openSidebar());
        document.getElementById('closeSidebarBtn').addEventListener('click', () => this.closeSidebar());
        document.getElementById('sidebarBackdrop').addEventListener('click', () => this.closeSidebar());

        // Send
        this.sendBtn.addEventListener('click', () => this.sendMessage());
        this.messageInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendMessage(); } });
        this.messageInput.addEventListener('input', () => this.autoResizeTextarea());

        // Welcome chips
        document.querySelectorAll('.chip').forEach(chip => {
            chip.addEventListener('click', () => {
                this.messageInput.value = chip.dataset.prompt || chip.textContent;
                this.autoResizeTextarea();
                this.sendMessage();
            });
        });

        // Conversation search
        document.getElementById('searchInput')?.addEventListener('input', e => this.filterConversations(e.target.value));
    }

    // =================== Sidebar mobile ===================
    openSidebar() { document.getElementById('sidebar').classList.add('show'); document.getElementById('sidebarBackdrop').classList.add('show'); }
    closeSidebar() { document.getElementById('sidebar').classList.remove('show'); document.getElementById('sidebarBackdrop').classList.remove('show'); }

    // =================== Auth ===================
    async checkAuthStatus() {
        try {
            const r = await fetch('/api/user');
            const data = await r.json();
            if (data.success) {
                this.isLoggedIn = true;
                this.userProfile = data.profile;
                this.usernameDisplay.textContent = data.profile?.name || data.username;
                this.dropdownUsername.textContent = data.profile?.name || data.username;
                this.updateUIForLoggedIn();
                await this.loadConversations();
                this.loadDocuments();
                // Show empty welcome by default; user types to auto-create
                this.showChatView(true);
            } else {
                this.isLoggedIn = false;
                this.userProfile = null;
                this.updateUIForLoggedOut();
                this.authModal.show();
            }
        } catch (e) {
            console.error('auth check', e);
            this.updateUIForLoggedOut();
            this.authModal.show();
        }
    }

    updateUIForLoggedIn() {
        document.getElementById('sidebarLoginBtn').style.display = 'none';
        document.getElementById('sidebarLogoutBtn').style.display = 'block';
        document.getElementById('profileBtn').style.display = 'inline-flex';
        this.chatLimitSection.style.display = 'none';
    }

    updateUIForLoggedOut() {
        document.getElementById('sidebarLoginBtn').style.display = 'block';
        document.getElementById('sidebarLogoutBtn').style.display = 'none';
        document.getElementById('profileBtn').style.display = 'none';
        this.chatLimitSection.style.display = 'block';
        this.updateChatLimitDisplay();
    }

    getFreeChatCount() { return parseInt(localStorage.getItem('freeChatCount') || '0', 10); }
    incrementFreeChatCount() { localStorage.setItem('freeChatCount', String(this.getFreeChatCount() + 1)); this.updateChatLimitDisplay(); }
    resetFreeChatCount() { localStorage.removeItem('freeChatCount'); this.updateChatLimitDisplay(); }
    isFreeChatLimitReached() { return this.getFreeChatCount() >= this.freeChatLimit; }

    updateChatLimitDisplay() {
        const c = this.getFreeChatCount();
        const pct = Math.min(100, (c / this.freeChatLimit) * 100);
        this.chatLimitText.textContent = `${c}/${this.freeChatLimit}`;
        this.chatLimitBar.style.width = `${pct}%`;
        this.chatLimitBar.classList.remove('warn', 'danger');
        if (pct >= 100) this.chatLimitBar.classList.add('danger');
        else if (pct >= 60) this.chatLimitBar.classList.add('warn');
    }

    toggleProfileDropdown() {
        this.profileDropdown.style.display = (this.profileDropdown.style.display === 'block') ? 'none' : 'block';
    }

    openSettingsModal() {
        if (this.userProfile) {
            document.getElementById('profileName').value = this.userProfile.name || '';
            document.getElementById('profileEmail').value = this.userProfile.email || this.userProfile.username || '';
            document.getElementById('profileMobile').value = this.userProfile.mobile || '';
            document.getElementById('profileDob').value = this.userProfile.dob || '';
        }
        this.settingsModal.show();
    }

    async handleLogin() {
        const username = document.getElementById('loginUsername').value.trim();
        const password = document.getElementById('loginPassword').value.trim();
        const err = document.getElementById('loginError');
        const recaptchaResponse = (window.grecaptcha && loginWidget !== null) ? grecaptcha.getResponse(loginWidget) : '';
        if (!recaptchaResponse && recaptchaSiteKey) { err.textContent = 'Please complete the reCAPTCHA.'; err.style.display = 'block'; return; }
        try {
            const r = await fetch('/api/login', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ username, password, recaptcha_response: recaptchaResponse }) });
            const data = await r.json();
            if (data.success) {
                this.resetFreeChatCount();
                this.authModal.hide();
                document.getElementById('loginForm').reset();
                err.style.display = 'none';
                if (window.grecaptcha) grecaptcha.reset();
                this.checkAuthStatus();
            } else {
                err.textContent = data.error || 'Login failed'; err.style.display = 'block';
                if (window.grecaptcha) grecaptcha.reset();
            }
        } catch (e) {
            err.textContent = 'Login failed. Try again.'; err.style.display = 'block';
        }
    }

    async handleRegister() {
        const name = document.getElementById('regName').value.trim();
        const email = document.getElementById('regEmail').value.trim();
        const password = document.getElementById('regPassword').value.trim();
        const err = document.getElementById('registerError');
        const ok = document.getElementById('registerSuccess');
        const recaptchaResponse = (window.grecaptcha && registerWidget !== null) ? grecaptcha.getResponse(registerWidget) : '';
        if (!recaptchaResponse && recaptchaSiteKey) { err.textContent = 'Please complete the reCAPTCHA.'; err.style.display = 'block'; return; }
        try {
            const r = await fetch('/api/register', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name, email, password, recaptcha_response: recaptchaResponse }) });
            const data = await r.json();
            if (data.success) {
                err.style.display = 'none';
                ok.textContent = 'Registration successful! Please log in.';
                ok.style.display = 'block';
                document.getElementById('registerForm').reset();
                if (window.grecaptcha) grecaptcha.reset();
                setTimeout(() => { document.getElementById('login-tab').click(); ok.style.display = 'none'; }, 1800);
            } else {
                err.textContent = data.error || 'Registration failed'; err.style.display = 'block'; ok.style.display = 'none';
                if (window.grecaptcha) grecaptcha.reset();
            }
        } catch (e) { err.textContent = 'Failed. Try again.'; err.style.display = 'block'; }
    }

    async handleLogout() {
        await fetch('/api/logout', { method: 'POST' });
        this.isLoggedIn = false; this.userProfile = null; this.currentConversationId = null;
        this.updateUIForLoggedOut();
        this.conversationsList.innerHTML = '';
        this.showWelcome();
        this.authModal.show();
    }

    async handleProfileUpdate() {
        const name = document.getElementById('profileName').value.trim();
        const mobile = document.getElementById('profileMobile').value.trim();
        const dob = document.getElementById('profileDob').value.trim();
        const err = document.getElementById('profileError');
        const ok = document.getElementById('profileSuccess');
        try {
            const r = await fetch('/api/profile/update', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ name, mobile, dob }) });
            const data = await r.json();
            if (data.success) { ok.textContent = 'Profile updated!'; ok.style.display = 'block'; err.style.display = 'none'; this.checkAuthStatus(); setTimeout(() => ok.style.display = 'none', 2500); }
            else { err.textContent = data.error || 'Failed'; err.style.display = 'block'; }
        } catch (e) { err.textContent = 'Failed. Try again.'; err.style.display = 'block'; }
    }

    async handlePasswordChange() {
        const cur = document.getElementById('currentPassword').value.trim();
        const np = document.getElementById('newPassword').value.trim();
        const cp = document.getElementById('confirmPassword').value.trim();
        const err = document.getElementById('passwordError'); const ok = document.getElementById('passwordSuccess');
        if (np !== cp) { err.textContent = 'Passwords do not match'; err.style.display = 'block'; ok.style.display = 'none'; return; }
        try {
            const r = await fetch('/api/profile/change-password', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ current_password: cur, new_password: np }) });
            const data = await r.json();
            if (data.success) { ok.textContent = 'Password updated!'; ok.style.display = 'block'; err.style.display = 'none'; document.getElementById('passwordForm').reset(); setTimeout(() => ok.style.display = 'none', 2500); }
            else { err.textContent = data.error || 'Failed'; err.style.display = 'block'; ok.style.display = 'none'; }
        } catch (e) { err.textContent = 'Failed. Try again.'; err.style.display = 'block'; ok.style.display = 'none'; }
    }

    // =================== Views ===================
    setActiveNav(id) {
        document.querySelectorAll('.nav-item-row').forEach(el => el.classList.remove('active'));
        document.getElementById(id)?.classList.add('active');
    }

    showChatView(keepWelcome) {
        this.chatView.style.display = 'flex';
        this.analyzerView.style.display = 'none';
        this.makerView.style.display = 'none';
        this.setActiveNav('navChat');
        document.getElementById('headerTitle').textContent = this.currentConversationId ? 'Chat' : 'Briefly';
        if (keepWelcome && !this.currentConversationId) this.showWelcome();
        this.closeSidebar();
    }

    showAnalyzerView() {
        this.chatView.style.display = 'none';
        this.analyzerView.style.display = 'flex';
        this.makerView.style.display = 'none';
        this.setActiveNav('navAnalyzer');
        document.getElementById('headerTitle').textContent = 'Document Analyzer';
        this.showAnalyzerUpload();
        this.closeSidebar();
    }

    async showMakerView() {
        this.chatView.style.display = 'none';
        this.analyzerView.style.display = 'none';
        this.makerView.style.display = 'flex';
        this.setActiveNav('navMaker');
        document.getElementById('headerTitle').textContent = 'Document Maker';
        this.closeSidebar();
        if (!this.makerState.types || Object.keys(this.makerState.types).length === 0) await this.loadMakerConfig();
        this.renderMakerTypes();
        this.renderFormatPills();
    }

    showWelcome() {
        this._lastDividerKey = null;
        this.chatContainer.innerHTML = `
            <div class="welcome">
                <div class="welcome-glow"></div>
                <h2 class="welcome-title">Hello — what shall we tackle?</h2>
                <p class="welcome-sub">Ask anything. I'll keep it brief.</p>
                <div class="welcome-chips">
                    <button class="chip" data-prompt="Summarize quantum entanglement in 3 lines">Explain a concept</button>
                    <button class="chip" data-prompt="Write a polite email to reschedule a meeting">Draft an email</button>
                    <button class="chip" data-prompt="Give me 5 startup ideas in climate tech">Brainstorm ideas</button>
                </div>
            </div>`;
        // Re-bind chips
        this.chatContainer.querySelectorAll('.chip').forEach(chip => {
            chip.addEventListener('click', () => { this.messageInput.value = chip.dataset.prompt; this.autoResizeTextarea(); this.sendMessage(); });
        });
    }

    hideWelcome() {
        const w = this.chatContainer.querySelector('.welcome');
        if (w) w.remove();
    }

    // =================== Conversations ===================
    async loadConversations() {
        if (!this.isLoggedIn) return;
        try {
            const r = await fetch('/api/conversations');
            const data = await r.json();
            if (data.success) this.displayConversations(data.conversations);
        } catch (e) { console.error('load conv', e); }
    }

    displayConversations(list) {
        this.conversationsList.innerHTML = '';
        if (!list.length) {
            this.conversationsList.innerHTML = '<div class="muted text-center p-3" style="font-size:13px;">No conversations yet</div>';
            return;
        }
        list.forEach(conv => {
            const el = document.createElement('div');
            el.className = 'conversation-item';
            if (conv.id === this.currentConversationId) el.classList.add('active');
            el.dataset.id = conv.id;
            el.innerHTML = `
                <div class="conversation-title">${this.escapeHtml(conv.title)}</div>
                <div class="conversation-date">${new Date(conv.created_at + 'Z').toLocaleString()}</div>
                <button class="conversation-delete" data-id="${conv.id}" aria-label="Delete"><i class="fas fa-trash"></i></button>
            `;
            el.addEventListener('click', e => { if (!e.target.closest('.conversation-delete')) this.loadConversation(conv.id); });
            el.querySelector('.conversation-delete').addEventListener('click', e => { e.stopPropagation(); this.deleteConversation(conv.id); });
            this.conversationsList.appendChild(el);
        });
    }

    filterConversations(term) {
        const t = (term || '').toLowerCase();
        this.conversationsList.querySelectorAll('.conversation-item').forEach(el => {
            const title = el.querySelector('.conversation-title').textContent.toLowerCase();
            el.style.display = title.includes(t) ? 'block' : 'none';
        });
    }

    startNewChat() {
        // Just reset state — backend will auto-create on first message
        this.currentConversationId = null;
        this.showChatView(true);
        document.querySelectorAll('.conversation-item').forEach(el => el.classList.remove('active'));
        this.messageInput.focus();
    }

    async loadConversation(id) {
        if (!this.isLoggedIn) return;
        this.currentConversationId = id;
        this.showChatView(false);
        document.querySelectorAll('.conversation-item').forEach(el => {
            el.classList.toggle('active', parseInt(el.dataset.id) === id);
        });
        try {
            const r = await fetch(`/api/conversations/${id}/messages`);
            const data = await r.json();
            if (data.success) this.displayMessages(data.messages);
        } catch (e) { console.error('load conv msgs', e); }
    }

    displayMessages(messages) {
        this.chatContainer.innerHTML = '';
        if (!messages.length) { this.showWelcome(); return; }
        this._lastDividerKey = null;
        messages.forEach(m => this.addMessage(m.content, m.role, false, false, m.created_at));
        this.scrollToBottom();
    }

    async deleteConversation(id) {
        if (!confirm('Delete this conversation?')) return;
        try {
            const r = await fetch(`/api/conversations/${id}/delete`, { method: 'POST' });
            const data = await r.json();
            if (data.success) {
                if (this.currentConversationId === id) { this.currentConversationId = null; this.showWelcome(); }
                this.loadConversations();
            }
        } catch (e) { this.showError('Failed to delete'); }
    }

    // =================== Date dividers ===================
    _dividerLabel(date) {
        const d = new Date(date);
        const now = new Date();
        const startOf = x => new Date(x.getFullYear(), x.getMonth(), x.getDate());
        const diff = Math.round((startOf(now) - startOf(d)) / 86400000);
        if (diff === 0) return 'Today';
        if (diff === 1) return 'Yesterday';
        if (diff === 2) return 'Day before yesterday';
        if (diff > 0 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
        return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: now.getFullYear() === d.getFullYear() ? undefined : 'numeric' });
    }

    _maybeAppendDivider(dateLike) {
        const d = new Date(dateLike);
        const key = d.toDateString();
        if (this._lastDividerKey === key) return;
        this._lastDividerKey = key;
        const div = document.createElement('div');
        div.className = 'date-divider';
        const span = document.createElement('span');
        span.textContent = this._dividerLabel(d);
        div.appendChild(span);
        this.chatContainer.appendChild(div);
    }

    _formatTime(dateLike) {
        const d = new Date(dateLike);
        return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: true });
    }

    _userDisplayName() {
        return (this.userProfile?.name) || (this.userProfile?.username) || (this.userProfile?.email) || 'You';
    }

    _userInitial() {
        const n = this._userDisplayName();
        return (n || 'U').trim().charAt(0).toUpperCase();
    }

    // =================== Chat ===================
    autoResizeTextarea() {
        this.messageInput.style.height = 'auto';
        this.messageInput.style.height = Math.min(this.messageInput.scrollHeight, 200) + 'px';
    }

    async sendMessage() {
        const message = this.messageInput.value.trim();
        if (!message || this.isLoading) return;
        if (!this.isLoggedIn && this.isFreeChatLimitReached()) {
            this.showError('Free chat limit reached. Please log in.');
            this.authModal.show(); return;
        }
        this.hideWelcome();
        const now = new Date().toISOString();
        this.addMessage(message, 'user', true, false, now);
        this.messageInput.value = '';
        this.autoResizeTextarea();

        this.isLoading = true;
        this.sendBtn.disabled = true;
        // Insert AI bubble with placeholder
        const aiEl = this.addMessage('', 'assistant', true, true, now);

        try {
            await this._streamChat(message, aiEl);
        } catch (e) {
            console.error(e);
            aiEl.remove();
            this.showError('Network error');
        } finally {
            this.isLoading = false;
            this.sendBtn.disabled = false;
            this.messageInput.focus();
            if (!this.isLoggedIn) this.incrementFreeChatCount();
        }
    }

    async _streamChat(message, aiEl) {
        const resp = await fetch('/api/chat/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, conversation_id: this.currentConversationId })
        });
        if (!resp.ok || !resp.body) throw new Error('Stream failed: ' + resp.status);

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        const contentEl = aiEl.querySelector('.message-content');
        contentEl.innerHTML = '<span class="streaming-caret"></span>';
        let accumulated = '';
        let buffer = '';

        const parseEvents = (chunk) => {
            buffer += chunk;
            const parts = buffer.split('\n\n');
            buffer = parts.pop() || '';
            const events = [];
            for (const block of parts) {
                let eventName = 'message';
                const dataLines = [];
                for (const line of block.split('\n')) {
                    if (line.startsWith('event:')) eventName = line.slice(6).trim();
                    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
                }
                if (dataLines.length) {
                    try { events.push({ event: eventName, data: JSON.parse(dataLines.join('\n')) }); } catch (e) {}
                }
            }
            return events;
        };

        let errored = false;
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            const events = parseEvents(chunk);
            for (const ev of events) {
                if (ev.event === 'meta') {
                    if (!this.currentConversationId && ev.data.conversation_id) {
                        this.currentConversationId = ev.data.conversation_id;
                        document.getElementById('headerTitle').textContent = 'Chat';
                        if (this.isLoggedIn) this.loadConversations();
                    }
                } else if (ev.event === 'error') {
                    errored = true;
                    aiEl.remove();
                    this.showError(ev.data.error || 'Generation failed');
                    return;
                } else if (ev.event === 'done') {
                    if (ev.data.full) accumulated = ev.data.full;
                    // Update timestamp on AI bubble if provided
                    if (ev.data.created_at) {
                        const t = aiEl.querySelector('.message-time');
                        if (t) t.textContent = this._formatTime(ev.data.created_at);
                    }
                } else {
                    // delta
                    if (ev.data.delta) {
                        accumulated += ev.data.delta;
                        contentEl.innerHTML = this.renderMarkdown(accumulated) + '<span class="streaming-caret"></span>';
                        this.scrollToBottom();
                    }
                }
            }
        }
        if (!errored) {
            contentEl.innerHTML = this.renderMarkdown(accumulated);
            // Hydrate copy buttons
            this._hydrateCodeBlocks(contentEl);
            this.scrollToBottom();
        }
    }

    addMessage(text, sender, scroll = true, isPlaceholder = false, createdAt = null) {
        const ts = createdAt ? new Date(createdAt + (createdAt.endsWith('Z') ? '' : (createdAt.includes('T') ? '' : 'Z'))) : new Date();
        this._maybeAppendDivider(ts);

        const wrap = document.createElement('div');
        wrap.className = `message ${sender}`;

        const side = document.createElement('div');
        side.className = 'message-side';
        const label = document.createElement('div');
        label.className = 'message-label';
        label.textContent = sender === 'user' ? this._userDisplayName() : 'AI';
        const avatar = document.createElement('div');
        avatar.className = 'message-avatar';
        if (sender === 'user') avatar.textContent = this._userInitial();
        else avatar.innerHTML = '<i class="fas fa-sparkles"></i>';
        side.append(label, avatar);

        const body = document.createElement('div');
        body.className = 'message-body';
        const time = document.createElement('div');
        time.className = 'message-time';
        time.textContent = this._formatTime(ts);
        const content = document.createElement('div');
        content.className = 'message-content';
        if (sender === 'user') {
            content.textContent = text;
        } else {
            content.innerHTML = isPlaceholder
                ? '<span class="muted"><i class="fas fa-spinner fa-spin me-2"></i>Thinking…</span>'
                : this.renderMarkdown(text);
            if (!isPlaceholder) this._hydrateCodeBlocks(content);
        }
        body.append(time, content);

        wrap.append(side, body);
        this.chatContainer.appendChild(wrap);
        if (scroll) this.scrollToBottom();
        return wrap;
    }

    // Full markdown renderer (marked + DOMPurify) — used only for AI messages
    renderMarkdown(text) {
        if (!text) return '';
        try {
            if (typeof marked === 'undefined') return this.escapeHtml(text).replace(/\n/g, '<br>');
            marked.setOptions({ breaks: true, gfm: true });
            const raw = marked.parse(text);
            const clean = (typeof DOMPurify !== 'undefined')
                ? DOMPurify.sanitize(raw, { ADD_ATTR: ['target', 'rel'] })
                : raw;
            return clean;
        } catch (e) {
            console.error('markdown error', e);
            return this.escapeHtml(text).replace(/\n/g, '<br>');
        }
    }

    // Add copy buttons to <pre><code> blocks inside a rendered element
    _hydrateCodeBlocks(root) {
        root.querySelectorAll('pre > code').forEach(code => {
            const pre = code.parentElement;
            if (pre.dataset.hydrated === '1') return;
            pre.dataset.hydrated = '1';
            const wrapper = document.createElement('div');
            wrapper.className = 'code-block-wrapper';
            const header = document.createElement('div');
            header.className = 'code-block-header';
            // language detection
            const langMatch = (code.className || '').match(/language-(\w+)/);
            const language = langMatch ? langMatch[1] : 'text';
            header.innerHTML = `<span class="code-language">${language}</span>`;
            const btn = document.createElement('button');
            btn.className = 'copy-btn';
            btn.innerHTML = '<i class="fas fa-copy"></i> Copy';
            btn.addEventListener('click', () => {
                navigator.clipboard.writeText(code.textContent).then(() => {
                    const o = btn.innerHTML;
                    btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
                    setTimeout(() => btn.innerHTML = o, 1500);
                });
            });
            header.appendChild(btn);
            // Replace <pre> with wrapper containing header + pre
            pre.classList.add('code-block');
            pre.parentNode.insertBefore(wrapper, pre);
            wrapper.appendChild(header);
            wrapper.appendChild(pre);
        });
        // Inline <code>
        root.querySelectorAll('code').forEach(c => {
            if (c.parentElement.tagName !== 'PRE' && !c.classList.contains('inline-code')) {
                c.classList.add('inline-code');
            }
        });
    }

    formatMessage(text) {
        // Backwards-compat for the analyzer summary etc. (escaped + light markdown)
        let f = this.escapeHtml(text);
        f = f.replace(/```(\w+)?\n([\s\S]*?)```/g, (m, lang, code) => {
            const language = lang || 'text';
            return `<pre class="code-block"><code class="language-${language}">${code.trim()}</code></pre>`;
        });
        f = f.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
        f = f.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        f = f.replace(/\n/g, '<br>');
        f = f.replace(/https?:\/\/[^\s<]+/g, m => `<a href="${m}" target="_blank" rel="noopener">${m}</a>`);
        return f;
    }

    escapeHtml(text) {
        const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
        return (text || '').toString().replace(/[&<>"']/g, m => map[m]);
    }

    showError(msg) { this.errorToastMessage.textContent = msg; this.errorToast.show(); }
    scrollToBottom() { this.chatContainer.scrollTop = this.chatContainer.scrollHeight; }

    // =================== Document Analyzer ===================
    showAnalyzerUpload() {
        document.getElementById('docUploadSection').style.display = 'block';
        document.getElementById('docAnalysisSection').style.display = 'none';
        document.getElementById('docAnalyzerLoading').style.display = 'none';
        document.getElementById('docAnalyzerError').style.display = 'none';
        this._bindDragAndDrop();
    }

    _bindDragAndDrop() {
        const dz = document.getElementById('docDropZone');
        if (!dz || dz.dataset.dnd === '1') return;
        dz.dataset.dnd = '1';
        const fileInput = document.getElementById('docAnalyzerFile');
        ['dragenter', 'dragover'].forEach(ev => {
            dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.add('drag-over'); });
        });
        ['dragleave', 'drop'].forEach(ev => {
            dz.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove('drag-over'); });
        });
        dz.addEventListener('drop', e => {
            const f = e.dataTransfer?.files?.[0];
            if (!f) return;
            const allowed = ['pdf', 'docx', 'doc', 'txt'];
            const ext = f.name.split('.').pop().toLowerCase();
            if (!allowed.includes(ext)) { this.showError('Only PDF, DOCX or TXT files are supported'); return; }
            // Assign file to input via DataTransfer so existing form flow works
            const dt = new DataTransfer(); dt.items.add(f); fileInput.files = dt.files;
            // Auto-fill name if blank
            const nameInput = document.getElementById('docAnalyzerName');
            if (!nameInput.value.trim()) nameInput.value = f.name.replace(/\.[^.]+$/, '');
            // Trigger upload immediately
            this.handleAnalyzerUpload();
        });
    }

    async handleAnalyzerUpload() {
        const file = document.getElementById('docAnalyzerFile').files[0];
        const name = document.getElementById('docAnalyzerName').value.trim();
        const err = document.getElementById('docAnalyzerError'); const loading = document.getElementById('docAnalyzerLoading');
        const btn = document.getElementById('docAnalyzerUploadBtn');
        if (!file) { err.textContent = 'Please select a file'; err.style.display = 'block'; return; }
        const fd = new FormData(); fd.append('file', file); if (name) fd.append('name', name);
        loading.style.display = 'block'; err.style.display = 'none';
        btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i>Analyzing…';
        try {
            const r = await fetch('/api/upload-document', { method: 'POST', body: fd });
            const data = await r.json();
            if (data.success) {
                this.currentDocument = {
                    id: data.id,
                    filename: data.filename,
                    display_name: data.display_name || data.filename,
                    summary: data.summary,
                    topics: data.topics,
                    content: data.content,
                };
                this.renderAnalyzer();
                // Refresh document history in sidebar
                this.loadDocuments();
            } else { err.textContent = data.error || 'Failed'; err.style.display = 'block'; }
        } catch (e) { err.textContent = 'Upload failed'; err.style.display = 'block'; }
        finally { loading.style.display = 'none'; btn.disabled = false; btn.innerHTML = '<i class="fas fa-upload me-2"></i>Upload & Analyze'; }
    }

    renderAnalyzer() {
        document.getElementById('docUploadSection').style.display = 'none';
        document.getElementById('docAnalysisSection').style.display = 'block';
        document.getElementById('docAnalyzerTitle').textContent = this.currentDocument.display_name || this.currentDocument.filename;
        document.getElementById('docSummaryContent').innerHTML = this.renderMarkdown(this.currentDocument.summary || '');
        const topics = (this.currentDocument.topics || '').split(',').map(t => t.trim()).filter(Boolean);
        document.getElementById('docTopicsContent').innerHTML = topics.map(t => `<span class="topic-pill">${this.escapeHtml(t)}</span>`).join('');
        document.getElementById('docAnalyzerChatMessages').innerHTML = '';
        document.getElementById('docAnalyzerSearch').value = '';
    }

    // =================== Document history (Analyzer) ===================
    async loadDocuments() {
        if (!this.isLoggedIn) return;
        try {
            const r = await fetch('/api/documents');
            const data = await r.json();
            if (data.success) this.displayDocuments(data.documents);
        } catch (e) { console.error('load docs', e); }
    }

    displayDocuments(list) {
        const wrap = document.getElementById('documentsList');
        wrap.innerHTML = '';
        if (!list.length) {
            wrap.innerHTML = '<div class="muted text-center p-2" style="font-size:12px;">No saved documents</div>';
            return;
        }
        list.forEach(d => {
            const el = document.createElement('div');
            el.className = 'conversation-item';
            if (this.currentDocument && this.currentDocument.id === d.id) el.classList.add('active');
            el.dataset.docid = d.id;
            const created = d.created_at ? new Date(d.created_at.replace(' ', 'T') + 'Z').toLocaleString() : '';
            el.innerHTML = `
                <div class="conversation-title"><i class="fas fa-file-lines me-1" style="color:var(--accent);"></i>${this.escapeHtml(d.display_name || d.filename)}</div>
                <div class="conversation-date">${created}</div>
                <button class="conversation-delete" data-id="${d.id}" aria-label="Delete"><i class="fas fa-trash"></i></button>
            `;
            el.addEventListener('click', e => { if (!e.target.closest('.conversation-delete')) this.openDocument(d.id); });
            el.querySelector('.conversation-delete').addEventListener('click', e => { e.stopPropagation(); this.removeDocument(d.id); });
            wrap.appendChild(el);
        });
    }

    async openDocument(id) {
        try {
            const r = await fetch('/api/documents/' + id);
            const data = await r.json();
            if (!data.success) { this.showError(data.error || 'Failed to open'); return; }
            const d = data.document;
            this.currentDocument = {
                id: d.id,
                filename: d.filename,
                display_name: d.display_name || d.filename,
                summary: d.summary || '',
                topics: d.topics || '',
                content: d.content || '',
            };
            this.showAnalyzerView();
            this.renderAnalyzer();
            // Mark active in sidebar
            document.querySelectorAll('#documentsList .conversation-item').forEach(el => {
                el.classList.toggle('active', parseInt(el.dataset.docid) === id);
            });
        } catch (e) { this.showError('Failed to load document'); }
    }

    async removeDocument(id) {
        if (!confirm('Delete this saved document?')) return;
        try {
            const r = await fetch('/api/documents/' + id + '/delete', { method: 'POST' });
            const data = await r.json();
            if (data.success) {
                if (this.currentDocument && this.currentDocument.id === id) {
                    this.currentDocument = null;
                    this.showAnalyzerUpload();
                }
                this.loadDocuments();
            }
        } catch (e) { this.showError('Failed to delete'); }
    }

    // FIX: search now renders real DOM nodes (no escaped spans) by inserting
    // the highlight markup AFTER the formatter has escaped HTML.
    searchAnalyzerContent(term) {
        const target = document.getElementById('docSummaryContent');
        const summary = this.currentDocument?.summary || '';
        if (!term) { target.innerHTML = this.renderMarkdown(summary); return; }
        const safeTerm = term.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        target.innerHTML = this.renderMarkdown(summary);
        const regex = new RegExp(safeTerm, 'gi');
        this._highlightTextNodes(target, regex);
    }

    _highlightTextNodes(root, regex) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        const textNodes = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode);
        textNodes.forEach(node => {
            const value = node.nodeValue;
            if (!regex.test(value)) return;
            regex.lastIndex = 0;
            const frag = document.createDocumentFragment();
            let lastIndex = 0; let m;
            while ((m = regex.exec(value)) !== null) {
                if (m.index > lastIndex) frag.appendChild(document.createTextNode(value.slice(lastIndex, m.index)));
                const span = document.createElement('span');
                span.className = 'search-highlight';
                span.textContent = m[0];
                frag.appendChild(span);
                lastIndex = m.index + m[0].length;
                if (m[0].length === 0) regex.lastIndex++; // avoid infinite loop
            }
            if (lastIndex < value.length) frag.appendChild(document.createTextNode(value.slice(lastIndex)));
            node.parentNode.replaceChild(frag, node);
        });
    }

    async sendAnalyzerChat() {
        const input = document.getElementById('docAnalyzerChatInput');
        const msg = input.value.trim(); if (!msg || !this.currentDocument) return;
        const box = document.getElementById('docAnalyzerChatMessages');
        box.insertAdjacentHTML('beforeend', `<div class="doc-message user"><strong>You:</strong> ${this.escapeHtml(msg)}</div>`);
        input.value = '';
        const thinkingId = 'think-' + Date.now();
        box.insertAdjacentHTML('beforeend', `<div class="doc-message assistant" id="${thinkingId}"><i class="fas fa-spinner fa-spin me-2"></i>Thinking…</div>`);
        box.scrollTop = box.scrollHeight;
        try {
            const r = await fetch('/api/document-chat', { method: 'POST', headers: {'Content-Type':'application/json'},
                body: JSON.stringify({ message: msg, document_content: this.currentDocument.content, document_summary: this.currentDocument.summary }) });
            const data = await r.json();
            document.getElementById(thinkingId)?.remove();
            if (data.success) box.insertAdjacentHTML('beforeend', `<div class="doc-message assistant"><strong>AI:</strong> ${this.renderMarkdown(data.response || '')}</div>`);
            else box.insertAdjacentHTML('beforeend', `<div class="doc-message assistant"><strong>Error:</strong> ${this.escapeHtml(data.error||'Failed')}</div>`);
        } catch (e) {
            document.getElementById(thinkingId)?.remove();
            box.insertAdjacentHTML('beforeend', `<div class="doc-message assistant"><strong>Error:</strong> Network failure</div>`);
        }
        box.scrollTop = box.scrollHeight;
    }

    // =================== Document Maker ===================
    async loadMakerConfig() {
        try {
            const r = await fetch('/api/document-maker/types');
            const data = await r.json();
            if (data.success) { this.makerState.types = data.types; this.makerState.formats = data.formats; }
        } catch (e) { console.error('maker config', e); }
    }

    renderMakerTypes() {
        const grid = document.getElementById('docTypeGrid');
        grid.innerHTML = '';
        Object.entries(this.makerState.types).forEach(([key, t]) => {
            const card = document.createElement('div');
            card.className = 'type-card';
            card.dataset.type = key;
            card.dataset.testid = `maker-type-${key}`;
            card.setAttribute('data-testid', `maker-type-${key}`);
            card.innerHTML = `<i class="fas ${t.icon}"></i><span>${t.label}</span>`;
            card.addEventListener('click', () => { this.makerState.type = key; this.renderMakerTypes(); this.renderMakerFields(); });
            if (this.makerState.type === key) card.classList.add('active');
            grid.appendChild(card);
        });
        if (!this.makerState.type) document.getElementById('makerFields').innerHTML = '<p class="muted text-center my-3">Pick a document type to continue.</p>';
    }

    renderFormatPills() {
        const row = document.getElementById('formatRow');
        row.innerHTML = '';
        this.makerState.formats.forEach(f => {
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'format-pill' + (f === this.makerState.format ? ' active' : '');
            pill.textContent = f.toUpperCase();
            pill.setAttribute('data-testid', `maker-format-${f}`);
            pill.addEventListener('click', () => { this.makerState.format = f; this.renderFormatPills(); });
            row.appendChild(pill);
        });
    }

    renderMakerFields() {
        const c = document.getElementById('makerFields');
        const t = this.makerState.type;
        if (!t) { c.innerHTML = '<p class="muted text-center my-3">Pick a document type to continue.</p>'; return; }

        if (t === 'bill') {
            c.innerHTML = `
                <div class="maker-field-grid">
                    <div class="maker-field"><label>Invoice #</label><input id="f-invoice-number" value="INV-001"></div>
                    <div class="maker-field"><label>Date</label><input type="date" id="f-date" value="${new Date().toISOString().slice(0,10)}"></div>
                    <div class="maker-field"><label>Currency</label><input id="f-currency" value="$" maxlength="3"></div>
                    <div class="maker-field"><label>Client name</label><input id="f-client-name" placeholder="Acme Inc."></div>
                    <div class="maker-field full"><label>Client address</label><textarea id="f-client-address" rows="2" placeholder="Street, City…"></textarea></div>
                </div>
                <div class="mt-3">
                    <label class="form-label" style="color:var(--text-dim);font-size:13px;">Line items</label>
                    <div id="billItems" class="bill-items"></div>
                    <button type="button" class="btn-add-row mt-2" id="addBillItem"><i class="fas fa-plus me-2"></i>Add item</button>
                </div>
                <div class="maker-field full mt-3"><label>Notes (optional)</label><textarea id="f-notes" rows="2"></textarea></div>
            `;
            this._addBillItemRow({ name: 'Service A', qty: 1, price: 100 });
            this._addBillItemRow({ name: 'Service B', qty: 2, price: 50 });
            document.getElementById('addBillItem').addEventListener('click', () => this._addBillItemRow());
        }
        else if (t === 'resume') {
            c.innerHTML = `
                <div class="maker-field-grid">
                    <div class="maker-field full"><label>Full name</label><input id="f-full-name" placeholder="Jane Doe"></div>
                    <div class="maker-field"><label>Email</label><input id="f-email" placeholder="jane@example.com"></div>
                    <div class="maker-field"><label>Phone</label><input id="f-phone" placeholder="+1 555 0123"></div>
                    <div class="maker-field full"><label>Location</label><input id="f-location" placeholder="San Francisco, CA"></div>
                    <div class="maker-field full"><label>Professional summary</label><textarea id="f-summary" rows="3" placeholder="Senior engineer with 6+ years…"></textarea></div>
                    <div class="maker-field full"><label>Experience (one entry per line)</label><textarea id="f-experience" rows="5" placeholder="2022–Present · Senior Engineer @ Acme — led X, built Y\n2019–2022 · Engineer @ Beta — shipped Z"></textarea></div>
                    <div class="maker-field full"><label>Education (one entry per line)</label><textarea id="f-education" rows="3" placeholder="2015–2019 · B.Sc. Computer Science · MIT"></textarea></div>
                    <div class="maker-field full"><label>Skills (comma-separated)</label><textarea id="f-skills" rows="2" placeholder="Python, React, PostgreSQL, AWS"></textarea></div>
                </div>
            `;
        }
        else {
            // Generic doc: project_architecture / school_project / college_project / thesis / report / letter / meeting_minutes / business_plan / custom
            c.innerHTML = `
                <div class="maker-field-grid">
                    <div class="maker-field full"><label>Title</label><input id="f-title" placeholder="${this.escapeHtml(this.makerState.types[t]?.label || 'Document')}"></div>
                    <div class="maker-field full"><label>Subtitle (optional)</label><input id="f-subtitle" placeholder=""></div>
                </div>
                <div class="mt-3">
                    <label class="form-label" style="color:var(--text-dim);font-size:13px;">Sections (heading + body)</label>
                    <div id="sectionsBuilder" class="sections-builder"></div>
                    <button type="button" class="btn-add-row mt-2" id="addSection"><i class="fas fa-plus me-2"></i>Add section</button>
                </div>
                <div class="maker-field full mt-3">
                    <label>OR write a short brief (we'll expand it for you)</label>
                    <textarea id="f-content" rows="3" placeholder="A one-line description of what this document should cover…"></textarea>
                </div>
            `;
            const defaultSections = this._defaultSectionsFor(t);
            defaultSections.forEach(s => this._addSectionBlock(s));
            document.getElementById('addSection').addEventListener('click', () => this._addSectionBlock());
        }
    }

    _defaultSectionsFor(type) {
        const sets = {
            project_architecture: [
                { heading: 'Overview', body: 'High-level summary of the project.' },
                { heading: 'Architecture Diagram (description)', body: 'Describe the components and their interactions.' },
                { heading: 'Tech Stack', body: 'List frameworks, services and databases used.' },
                { heading: 'Data Flow', body: 'How data moves through the system.' },
            ],
            school_project: [
                { heading: 'Title & Objective', body: '' },
                { heading: 'Introduction', body: '' },
                { heading: 'Materials Used', body: '' },
                { heading: 'Conclusion', body: '' },
            ],
            college_project: [
                { heading: 'Abstract', body: '' },
                { heading: 'Introduction', body: '' },
                { heading: 'Literature Review', body: '' },
                { heading: 'Methodology', body: '' },
                { heading: 'Results', body: '' },
                { heading: 'Conclusion', body: '' },
            ],
            thesis: [
                { heading: 'Abstract', body: '' },
                { heading: 'Chapter 1 — Introduction', body: '' },
                { heading: 'Chapter 2 — Literature Review', body: '' },
                { heading: 'Chapter 3 — Methodology', body: '' },
                { heading: 'Chapter 4 — Results & Discussion', body: '' },
                { heading: 'Chapter 5 — Conclusion', body: '' },
                { heading: 'References', body: '' },
            ],
            report: [
                { heading: 'Executive Summary', body: '' },
                { heading: 'Findings', body: '' },
                { heading: 'Recommendations', body: '' },
            ],
            letter: [
                { heading: 'Recipient', body: '' },
                { heading: 'Body', body: '' },
                { heading: 'Sign-off', body: '' },
            ],
            meeting_minutes: [
                { heading: 'Attendees', body: '' },
                { heading: 'Agenda', body: '' },
                { heading: 'Discussion', body: '' },
                { heading: 'Action Items', body: '' },
            ],
            business_plan: [
                { heading: 'Executive Summary', body: '' },
                { heading: 'Market Opportunity', body: '' },
                { heading: 'Product / Service', body: '' },
                { heading: 'Go-to-market', body: '' },
                { heading: 'Financials', body: '' },
            ],
            custom: [],
        };
        return sets[type] || [];
    }

    _addBillItemRow(prefill) {
        const wrap = document.getElementById('billItems');
        const row = document.createElement('div');
        row.className = 'bill-item-row';
        row.innerHTML = `
            <input class="bi-name" placeholder="Item / service" value="${this.escapeHtml(prefill?.name||'')}">
            <input class="bi-qty" type="number" min="0" step="1" placeholder="Qty" value="${prefill?.qty||1}">
            <input class="bi-price" type="number" min="0" step="0.01" placeholder="Price" value="${prefill?.price||0}">
            <button type="button" class="remove-row"><i class="fas fa-xmark"></i></button>
        `;
        row.querySelector('.remove-row').addEventListener('click', () => row.remove());
        wrap.appendChild(row);
    }

    _addSectionBlock(prefill) {
        const wrap = document.getElementById('sectionsBuilder');
        const block = document.createElement('div');
        block.className = 'section-block';
        block.innerHTML = `
            <div class="d-flex justify-content-between align-items-center mb-2">
                <input class="sec-heading form-control" style="background:transparent;border:none;color:var(--text);font-weight:600;padding:0;" placeholder="Section heading" value="${this.escapeHtml(prefill?.heading||'')}">
                <button type="button" class="remove-section"><i class="fas fa-trash"></i></button>
            </div>
            <textarea class="sec-body form-control" rows="3" placeholder="Section body…">${this.escapeHtml(prefill?.body||'')}</textarea>
        `;
        block.querySelector('.remove-section').addEventListener('click', () => block.remove());
        wrap.appendChild(block);
    }

    _collectMakerData() {
        const t = this.makerState.type;
        if (t === 'bill') {
            const items = Array.from(document.querySelectorAll('#billItems .bill-item-row')).map(r => ({
                name: r.querySelector('.bi-name').value.trim(),
                qty: parseFloat(r.querySelector('.bi-qty').value || 0),
                price: parseFloat(r.querySelector('.bi-price').value || 0),
            })).filter(i => i.name);
            return {
                invoice_number: document.getElementById('f-invoice-number')?.value || 'INV-001',
                date: document.getElementById('f-date')?.value || '',
                currency: document.getElementById('f-currency')?.value || '$',
                client_name: document.getElementById('f-client-name')?.value || '',
                client_address: document.getElementById('f-client-address')?.value || '',
                notes: document.getElementById('f-notes')?.value || '',
                items,
                title: 'Invoice'
            };
        }
        if (t === 'resume') {
            return {
                title: document.getElementById('f-full-name')?.value || 'Resume',
                full_name: document.getElementById('f-full-name')?.value || '',
                email: document.getElementById('f-email')?.value || '',
                phone: document.getElementById('f-phone')?.value || '',
                location: document.getElementById('f-location')?.value || '',
                summary: document.getElementById('f-summary')?.value || '',
                experience: document.getElementById('f-experience')?.value || '',
                education: document.getElementById('f-education')?.value || '',
                skills: document.getElementById('f-skills')?.value || '',
            };
        }
        // Generic
        const sections = Array.from(document.querySelectorAll('#sectionsBuilder .section-block')).map(b => ({
            heading: b.querySelector('.sec-heading').value.trim(),
            body: b.querySelector('.sec-body').value.trim(),
        })).filter(s => s.heading || s.body);
        return {
            title: document.getElementById('f-title')?.value || this.makerState.types[t]?.label || 'Document',
            subtitle: document.getElementById('f-subtitle')?.value || '',
            sections,
            content: document.getElementById('f-content')?.value || '',
        };
    }

    async generateDocument() {
        if (!this.makerState.type) { this.showError('Pick a document type first'); return; }
        const data = this._collectMakerData();
        const fmt = this.makerState.format;
        const status = document.getElementById('makerStatus');
        const btn = document.getElementById('generateDocBtn');
        status.style.display = 'block';
        status.className = 'alert alert-info mt-3';
        status.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i>Building your ' + fmt.toUpperCase() + ' file…';
        btn.disabled = true;

        try {
            const r = await fetch('/api/document-maker/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ doc_type: this.makerState.type, format: fmt, data })
            });
            if (!r.ok) {
                const errData = await r.json().catch(() => ({}));
                throw new Error(errData.error || ('HTTP ' + r.status));
            }
            const blob = await r.blob();
            const ext = fmt;
            const cd = r.headers.get('content-disposition') || '';
            const m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
            const filename = m ? decodeURIComponent(m[1]) : `document.${ext}`;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = filename;
            document.body.appendChild(a); a.click(); a.remove();
            URL.revokeObjectURL(url);
            status.className = 'alert alert-success mt-3';
            status.innerHTML = `<i class="fas fa-circle-check me-2"></i>Downloaded <b>${this.escapeHtml(filename)}</b>`;
        } catch (e) {
            status.className = 'alert alert-danger mt-3';
            status.innerHTML = `<i class="fas fa-circle-exclamation me-2"></i>${this.escapeHtml(e.message || 'Generation failed')}`;
        } finally {
            btn.disabled = false;
        }
    }
}

// Global helper
function copyCode(id) {
    const el = document.getElementById(id); if (!el) return;
    navigator.clipboard.writeText(el.textContent).then(() => {
        const btn = el.closest('.code-block-wrapper').querySelector('.copy-btn');
        const o = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-check"></i> Copied!';
        setTimeout(() => btn.innerHTML = o, 1800);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    window.chatApp = new ChatApp();
    console.log('Briefly initialised');
});
