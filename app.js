'use strict';

(() => {
  const API_BASE = 'https://ultron-api.zaiduu1911.workers.dev';
  const STORAGE = {
    chats: 'ultron_chats_v2', selected: 'ultron_selected_v2', theme: 'ultron_theme_v2',
    settings: 'ultron_settings_v2', folders: 'ultron_folders_v2', prompts: 'ultron_prompts_v2',
    tasks: 'ultron_tasks_v2', reminders: 'ultron_reminders_v2'
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const safeParse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
  const readStore = (key, fallback) => safeParse(localStorage.getItem(key), fallback);
  const writeStore = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast('Browser storage is full. Export and clear older chats.'); } };
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const state = {
    chats: readStore(STORAGE.chats, []), selectedId: localStorage.getItem(STORAGE.selected) || '',
    folders: readStore(STORAGE.folders, ['Personal', 'Study', 'Projects']),
    prompts: readStore(STORAGE.prompts, []), tasks: readStore(STORAGE.tasks, []), reminders: readStore(STORAGE.reminders, []),
    settings: readStore(STORAGE.settings, { personality: 'ultron', responseLength: 'concise', instructions: '', memory: '', speakReplies: false, voice: '' }),
    pendingFiles: [], web: false, thinking: false, imageMode: false, busy: false, aborter: null,
    currentPanel: 'recent', toastTimer: null, recognition: null, selectedVoice: null, remindersTimer: null
  };

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => node.classList.remove('show'), 2700);
  }

  function persist() {
    writeStore(STORAGE.chats, state.chats);
    localStorage.setItem(STORAGE.selected, state.selectedId || '');
    writeStore(STORAGE.folders, state.folders);
    writeStore(STORAGE.prompts, state.prompts);
    writeStore(STORAGE.tasks, state.tasks);
    writeStore(STORAGE.reminders, state.reminders);
    writeStore(STORAGE.settings, state.settings);
  }

  function selectedChat() { return state.chats.find(chat => chat.id === state.selectedId) || null; }

  function createChat() {
    const chat = { id: uid(), title: 'New chat', folder: '', updatedAt: Date.now(), messages: [] };
    state.chats.unshift(chat);
    state.selectedId = chat.id;
    persist();
    renderWorkspace();
    renderHistory();
    closeSidebar();
    $('#messageInput').focus();
    return chat;
  }

  function ensureChat() { return selectedChat() || createChat(); }

  function activateChat(id) {
    if (!state.chats.some(chat => chat.id === id)) return;
    state.selectedId = id;
    persist();
    renderWorkspace();
    renderHistory();
    closeSidebar();
  }

  function renderHistory() {
    const filter = ($('#chatSearch').value || '').trim().toLowerCase();
    const list = $('#historyList');
    const chats = state.chats.filter(chat => !filter || chat.title.toLowerCase().includes(filter) || chat.messages.some(m => (m.content || '').toLowerCase().includes(filter)));
    list.replaceChildren();
    if (!chats.length) {
      const empty = document.createElement('div'); empty.className = 'history-empty';
      empty.textContent = filter ? 'No matching chats.' : 'Your conversations will appear here.';
      list.append(empty); return;
    }
    chats.slice(0, 60).forEach(chat => {
      const button = document.createElement('button'); button.className = `history-item${chat.id === state.selectedId ? ' active' : ''}`;
      button.innerHTML = `<span class="history-icon">◦</span><span></span>`;
      $('span:last-child', button).textContent = chat.title || 'New chat';
      button.title = chat.title || 'New chat';
      button.addEventListener('click', () => activateChat(chat.id));
      list.append(button);
    });
  }

  function markdownToHTML(source) {
    const text = String(source || '');
    let html;
    try {
      html = window.marked ? marked.parse(text, { breaks: true, gfm: true }) : `<p>${escapeHTML(text).replace(/\n/g, '<br>')}</p>`;
    } catch { html = `<p>${escapeHTML(text).replace(/\n/g, '<br>')}</p>`; }
    return window.DOMPurify ? DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }) : html;
  }

  function appendCodeCopyButtons(container) {
    $$('pre', container).forEach(pre => {
      if ($('.code-copy', pre)) return;
      const button = document.createElement('button'); button.className = 'code-copy'; button.type = 'button'; button.textContent = 'Copy code';
      button.addEventListener('click', async () => {
        const code = $('code', pre)?.innerText || '';
        try { await navigator.clipboard.writeText(code); toast('Code copied.'); } catch { toast('Could not access clipboard.'); }
      });
      pre.append(button);
    });
  }

  function addSources(container, sources) {
    if (!Array.isArray(sources) || !sources.length) return;
    const wrap = document.createElement('div'); wrap.className = 'source-list';
    const label = document.createElement('strong'); label.textContent = 'Sources'; wrap.append(label);
    sources.slice(0, 6).forEach((source, index) => {
      if (!source.url) return;
      const link = document.createElement('a'); link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = `[${index + 1}] ${source.title || source.url}`; wrap.append(link);
    });
    if (wrap.children.length > 1) container.append(wrap);
  }

  function makeAssistantRow() {
    const row = document.createElement('article'); row.className = 'message-row assistant';
    const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.textContent = 'U';
    const body = document.createElement('div'); body.className = 'message-body';
    const bubble = document.createElement('div'); bubble.className = 'message-bubble'; bubble.innerHTML = '<div class="typing-indicator"><span></span><span></span><span></span></div>';
    const actions = document.createElement('div'); actions.className = 'message-actions';
    body.append(bubble, actions); row.append(avatar, body); $('#chatStream').querySelector('.message-list').append(row);
    return { row, bubble, actions };
  }

  function addMessageActions(actions, text) {
    actions.replaceChildren();
    const makeButton = (label, fn, title = label) => {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.title = title;
      button.addEventListener('click', fn); actions.append(button);
    };
    makeButton('Copy', async () => { try { await navigator.clipboard.writeText(text); toast('Answer copied.'); } catch { toast('Clipboard unavailable.'); } });
    makeButton('Read aloud', () => speak(text));
    makeButton('Save prompt', () => { const chat = selectedChat(); const lastUser = chat ? [...chat.messages].reverse().find(message => message.role === 'user') : null; savePrompt(lastUser?.content || text); });
    const time = document.createElement('span'); time.className = 'message-time'; time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); actions.append(time);
  }

  function renderSingleMessage(message, root) {
    const row = document.createElement('article'); row.className = `message-row ${message.role === 'user' ? 'user' : 'assistant'}`;
    if (message.role !== 'user') { const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.textContent = 'U'; row.append(avatar); }
    const body = document.createElement('div'); body.className = 'message-body';
    const bubble = document.createElement('div'); bubble.className = 'message-bubble';
    if (message.role === 'assistant') bubble.innerHTML = markdownToHTML(message.content || '');
    else bubble.textContent = message.content || '';
    if (message.role === 'user' && Array.isArray(message.attachmentNames) && message.attachmentNames.length) {
      const names = document.createElement('div'); names.style.cssText = 'font-size:10px;color:var(--muted);margin-top:8px';
      names.textContent = `Attached: ${message.attachmentNames.join(', ')}`; bubble.append(names);
    }
    body.append(bubble);
    if (message.role === 'assistant') {
      addSources(body, message.sources);
      const actions = document.createElement('div'); actions.className = 'message-actions';
      addMessageActions(actions, message.content || ''); body.append(actions);
      appendCodeCopyButtons(bubble);
    }
    row.append(body); root.append(row);
  }

  function renderWorkspace() {
    const chat = selectedChat();
    const welcome = $('#welcome'); const stream = $('#chatStream');
    stream.replaceChildren();
    if (!chat || !chat.messages.length) {
      welcome.classList.remove('hidden'); stream.classList.remove('active');
      $('#messageInput').placeholder = 'Message ULTRON…'; return;
    }
    welcome.classList.add('hidden'); stream.classList.add('active');
    const list = document.createElement('div'); list.className = 'message-list'; stream.append(list);
    chat.messages.forEach(message => renderSingleMessage(message, list));
    requestAnimationFrame(() => { stream.scrollTop = stream.scrollHeight; });
  }

  function setConnection(online, label) {
    const dot = $('#connectionDot'); const sideDot = $('#sidebarStatusDot');
    dot.classList.toggle('offline', !online); sideDot.classList.toggle('offline', !online);
    $('#connectionLabel').textContent = label; $('#sidebarStatusText').textContent = online ? 'AI connected' : 'API unavailable';
  }

  async function checkConnection() {
    try {
      const response = await fetch(`${API_BASE}/api/health`, { method: 'GET', signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error('Worker unavailable');
      const data = await response.json();
      setConnection(true, data.ai ? 'AI online' : 'Worker online');
    } catch { setConnection(false, 'Connection unavailable'); }
  }

  function updateTypingState() {
    $('#suggestionGrid').classList.toggle('is-muted', !!$('#messageInput').value.trim());
  }

  function resizeInput() {
    const input = $('#messageInput'); input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
    updateTypingState();
  }

  async function parseFile(file) {
    const entry = { id: uid(), name: file.name, type: file.type, kind: 'document', text: '', imageData: '', preview: '' };
    if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name} is over 12 MB.`);
    if (file.type.startsWith('image/')) {
      if (file.size > 6 * 1024 * 1024) throw new Error('Images must be 6 MB or smaller.');
      const original = await fileToDataURL(file);
      entry.kind = 'image'; entry.imageData = await compressImage(original); entry.preview = entry.imageData;
      return entry;
    }
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      entry.text = await extractPDF(file); return entry;
    }
    if (file.name.toLowerCase().endsWith('.docx')) {
      if (!window.mammoth) throw new Error('DOCX reader did not load. Try a TXT or PDF file.');
      const array = await file.arrayBuffer(); const result = await mammoth.extractRawText({ arrayBuffer: array });
      entry.text = (result.value || '').slice(0, 45000); return entry;
    }
    if (/\.(txt|md|csv|json)$/i.test(file.name) || file.type.startsWith('text/')) {
      entry.text = (await file.text()).slice(0, 45000); return entry;
    }
    throw new Error(`Unsupported file type: ${file.name}`);
  }

  function fileToDataURL(file) {
    return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Could not read this file.')); reader.readAsDataURL(file); });
  }

  async function compressImage(dataUrl) {
    return new Promise(resolve => {
      const img = new Image(); img.onload = () => {
        const max = 1500; const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas'); canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', .82));
      }; img.onerror = () => resolve(dataUrl); img.src = dataUrl;
    });
  }

  async function extractPDF(file) {
    const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
    const bytes = new Uint8Array(await file.arrayBuffer()); const pdf = await pdfjs.getDocument({ data: bytes }).promise;
    let output = '';
    for (let pageNum = 1; pageNum <= Math.min(pdf.numPages, 35); pageNum++) {
      const page = await pdf.getPage(pageNum); const content = await page.getTextContent();
      output += `\n[Page ${pageNum}]\n${content.items.map(item => item.str || '').join(' ')}\n`;
      if (output.length > 45000) break;
    }
    return output.slice(0, 45000);
  }

  function renderAttachmentStrip() {
    const strip = $('#attachmentStrip'); strip.replaceChildren(); strip.hidden = !state.pendingFiles.length;
    state.pendingFiles.forEach(file => {
      const chip = document.createElement('div'); chip.className = 'attachment-chip';
      if (file.preview) { const img = document.createElement('img'); img.src = file.preview; img.alt = file.name; chip.append(img); }
      const label = document.createElement('span'); label.textContent = file.name; chip.append(label);
      if (file.text) { const ready = document.createElement('small'); ready.textContent = 'Ready'; chip.append(ready); }
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove ${file.name}`);
      remove.addEventListener('click', () => { state.pendingFiles = state.pendingFiles.filter(item => item.id !== file.id); renderAttachmentStrip(); });
      chip.append(remove); strip.append(chip);
    });
  }

  async function handleFiles(files) {
    for (const file of Array.from(files || [])) {
      try {
        const entry = await parseFile(file); state.pendingFiles.push(entry); renderAttachmentStrip();
      } catch (error) { toast(error.message || 'Could not read the selected file.'); }
    }
  }

  function buildApiMessages(chat) {
    return chat.messages.slice(-16).map(message => ({ role: message.role, content: message.content }));
  }

  function setBusy(busy) {
    state.busy = busy; $('#sendBtn').disabled = busy; $('#attachBtn').disabled = busy;
    $('#sendBtn').innerHTML = busy ? '<span>■</span>' : '<span>↑</span>';
    $('#sendBtn').setAttribute('aria-label', busy ? 'Stop response' : 'Send message');
  }

  async function sendMessage(forcedText = '') {
    if (state.busy) { state.aborter?.abort(); return; }
    const input = $('#messageInput'); let text = (forcedText || input.value).trim();
    if (!text && !state.pendingFiles.length) return;
    const newsCommand = text.match(/^\/news\s+(.+)$/i);
    if (newsCommand) { text = `Find recent news about: ${newsCommand[1]}. Summarise current reports and distinguish event dates from article publication dates.`; state.web = true; setToggle($('#webBtn'), true); }
    const attachments = state.pendingFiles.slice(); state.pendingFiles = []; renderAttachmentStrip();
    input.value = ''; resizeInput();
    const chat = ensureChat();
    let userContent = text;
    const docs = attachments.filter(file => file.text).map(file => `\n\n[Attached document: ${file.name}]\n${file.text}`).join('\n');
    userContent += docs;
    if (!userContent.trim() && attachments.length) userContent = `Please analyse the attached file${attachments.length > 1 ? 's' : ''}.`;
    if (userContent.length > 54000) userContent = userContent.slice(0, 54000) + '\n[Document text truncated.]';

    const userMessage = { id: uid(), role: 'user', content: userContent, attachmentNames: attachments.map(file => file.name), createdAt: Date.now() };
    chat.messages.push(userMessage); chat.updatedAt = Date.now();
    if (chat.title === 'New chat') chat.title = (text || attachments[0]?.name || 'New chat').slice(0, 48);
    persist(); renderWorkspace(); renderHistory();

    // Local utility commands do not consume an AI request.
    const command = await handleLocalCommand(text, chat);
    if (command) { persist(); renderWorkspace(); renderHistory(); return; }

    if (state.imageMode) {
      await generateImage(text || 'Create a suitable image based on the attached context.', chat);
      state.imageMode = false; $('#imageModeBtn').setAttribute('aria-pressed', 'false'); $('#messageInput').placeholder = 'Message ULTRON…';
      return;
    }

    const imageFiles = attachments.filter(file => file.kind === 'image');
    const apiMessages = buildApiMessages(chat);
    if (imageFiles.length) {
      const latest = apiMessages[apiMessages.length - 1];
      latest.content = [{ type: 'text', text: latest.content }, ...imageFiles.slice(0, 2).map(file => ({ type: 'image_url', image_url: { url: file.imageData } }))];
    }

    const { bubble, actions } = makeAssistantRow();
    setBusy(true); state.aborter = new AbortController();
    const mode = $('#modeSelect').value;
    const body = {
      messages: apiMessages, mode, model: $('#modelSelect').value, thinking: state.thinking, research: state.web || mode === 'research' || !!newsCommand,
      personality: state.settings.personality, responseLength: state.settings.responseLength,
      instructions: state.settings.instructions, memory: state.settings.memory,
      userId: getLocalUserId()
    };
    try {
      const response = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        signal: state.aborter.signal
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${response.status}).`);
      }
      let answer = '';
      await readSSE(response, chunk => {
        answer += chunk;
        bubble.innerHTML = markdownToHTML(answer || ' ');
        appendCodeCopyButtons(bubble);
        $('#chatStream').scrollTop = $('#chatStream').scrollHeight;
      });
      const sourcesHeader = response.headers.get('X-ULTRON-Sources');
      let sources = [];
      try { sources = sourcesHeader ? JSON.parse(decodeURIComponent(sourcesHeader)) : []; } catch { sources = []; }
      if (!answer.trim()) answer = 'I did not receive a response. Try again.';
      const assistantMessage = { id: uid(), role: 'assistant', content: answer, sources, createdAt: Date.now() };
      chat.messages.push(assistantMessage); chat.updatedAt = Date.now();
      bubble.innerHTML = markdownToHTML(answer); appendCodeCopyButtons(bubble); addSources(bubble.parentElement, sources);
      addMessageActions(actions, answer);
      persist(); renderHistory();
      if (state.settings.speakReplies) speak(answer);
    } catch (error) {
      if (error.name === 'AbortError') {
        const stopped = bubble.innerText.trim();
        const partial = stopped || 'Response stopped.';
        chat.messages.push({ id: uid(), role: 'assistant', content: partial, createdAt: Date.now() });
        bubble.innerHTML = markdownToHTML(partial); addMessageActions(actions, partial); persist();
      } else {
        bubble.innerHTML = `<p>${escapeHTML(error.message || 'Something went wrong.')}</p><p style="color:var(--subtle);font-size:11px">Check the Worker URL, AI binding, and optional search key.</p>`;
        toast('ULTRON could not complete that request.');
      }
    } finally {
      setBusy(false); state.aborter = null; $('#messageInput').focus();
      $('#chatStream').scrollTop = $('#chatStream').scrollHeight;
      if (state.thinking) { state.thinking = false; $('#thinkBtn').setAttribute('aria-pressed', 'false'); }
    }
  }

  async function readSSE(response, onText) {
    if (!response.body) throw new Error('Streaming is not available in this browser.');
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/); buffer = events.pop() || '';
      for (const event of events) {
        const line = event.split(/\r?\n/).find(item => item.startsWith('data:'));
        if (!line) continue;
        const payload = line.slice(5).trim(); if (!payload || payload === '[DONE]') continue;
        try {
          const data = JSON.parse(payload);
          const text = data.response ?? data.choices?.[0]?.delta?.content ?? data.delta?.content ?? data.output_text ?? '';
          if (typeof text === 'string' && text) onText(text);
        } catch { onText(payload); }
      }
    }
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try { const data = JSON.parse(payload); const text = data.response ?? data.choices?.[0]?.delta?.content ?? ''; if (text) onText(text); }
        catch { onText(payload); }
      }
    }
  }

  async function generateImage(prompt, chat) {
    if (!prompt.trim()) { toast('Describe the image first.'); return; }
    const { bubble, actions } = makeAssistantRow();
    bubble.textContent = 'Generating image…'; setBusy(true);
    try {
      state.aborter = new AbortController();
      const response = await fetch(`${API_BASE}/api/image`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }), signal: state.aborter.signal });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'Image generation failed.'); }
      const blob = await response.blob(); const imageUrl = URL.createObjectURL(blob);
      bubble.replaceChildren(); const img = document.createElement('img'); img.src = imageUrl; img.alt = prompt; img.style.cssText = 'max-width:100%;border-radius:12px;display:block'; bubble.append(img);
      const download = document.createElement('a'); download.href = imageUrl; download.download = `ultron-image-${Date.now()}.jpg`; download.textContent = 'Save image'; download.style.cssText = 'display:inline-block;margin-top:9px;font-size:11px;color:var(--purple)'; bubble.append(download);
      const record = { id: uid(), role: 'assistant', content: `Generated image: ${prompt}`, createdAt: Date.now() };
      chat.messages.push(record); chat.updatedAt = Date.now(); addMessageActions(actions, record.content); persist(); renderHistory();
    } catch (error) {
      bubble.textContent = error.message || 'Image generation failed.'; toast('Image generation failed.');
    } finally { setBusy(false); state.aborter = null; }
  }

  async function handleLocalCommand(text, chat) {
    const weatherMatch = text.match(/^\/weather\s*(.*)$/i);
    if (weatherMatch) {
      const place = weatherMatch[1].trim();
      if (!place && !navigator.geolocation) { appendLocalAnswer(chat, 'Location lookup is not supported in this browser. Try `/weather Ranchi`.'); return true; }
      try {
        const params = new URLSearchParams();
        if (place) params.set('place', place);
        else {
          const coords = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 }));
          params.set('lat', coords.coords.latitude); params.set('lon', coords.coords.longitude);
        }
        const response = await fetch(`${API_BASE}/api/weather?${params}`); const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Weather lookup failed.');
        const answer = `**Weather for ${data.location}**\n\n${data.description}. Temperature: **${data.temperature}°C** (feels like ${data.feelsLike}°C). Humidity: ${data.humidity}%. Wind: ${data.wind} km/h.`;
        appendLocalAnswer(chat, answer); return true;
      } catch (error) { appendLocalAnswer(chat, `Weather lookup failed: ${error.message}`); return true; }
    }
    return false;
  }

  function appendLocalAnswer(chat, content) {
    chat.messages.push({ id: uid(), role: 'assistant', content, createdAt: Date.now() }); chat.updatedAt = Date.now(); persist(); renderWorkspace(); renderHistory();
  }

  function getLocalUserId() {
    let id = localStorage.getItem('ultron_local_profile_id');
    if (!id) { id = uid(); localStorage.setItem('ultron_local_profile_id', id); }
    return id;
  }

  function openSidebar() { $('#sidebar').classList.add('open'); $('#mobileScrim').classList.add('visible'); }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#mobileScrim').classList.remove('visible'); }

  function openPanel(name) {
    state.currentPanel = name; $('#panelDrawer').hidden = false;
    $$('.nav-item[data-panel]').forEach(item => item.classList.toggle('active', item.dataset.panel === name));
    const config = {
      recent: ['WORKSPACE', 'Recent chats'], folders: ['ORGANISE', 'Folders'], prompts: ['LIBRARY', 'Saved prompts'],
      tasks: ['PRODUCTIVITY', 'Tasks'], reminders: ['PRODUCTIVITY', 'Reminders']
    }[name] || ['WORKSPACE', 'Workspace'];
    $('#panelEyebrow').textContent = config[0]; $('#panelTitle').textContent = config[1];
    renderPanelContent(name);
  }

  function renderPanelContent(name) {
    const root = $('#panelContent'); root.replaceChildren();
    if (name === 'recent') {
      state.chats.slice(0, 40).forEach(chat => {
        const card = document.createElement('div'); card.className = 'panel-card panel-card-row';
        const info = document.createElement('div'); const title = document.createElement('h3'); title.textContent = chat.title; const detail = document.createElement('p'); detail.textContent = `${chat.messages.length} messages · ${new Date(chat.updatedAt).toLocaleDateString()}`;
        info.append(title, detail); card.append(info);
        const open = document.createElement('button'); open.className = 'panel-action'; open.textContent = 'Open'; open.addEventListener('click', () => { activateChat(chat.id); $('#panelDrawer').hidden = true; }); card.append(open); root.append(card);
      });
      if (!state.chats.length) root.append(emptyPanel('No chats yet. Start a conversation to see it here.'));
      return;
    }
    if (name === 'folders') {
      const add = panelButton('＋ New folder', () => {
        const name = prompt('Folder name?'); if (!name?.trim()) return;
        if (!state.folders.includes(name.trim())) state.folders.push(name.trim()); persist(); renderPanelContent('folders');
      }); root.append(add);
      state.folders.forEach(folder => {
        const row = document.createElement('div'); row.className = 'folder-row'; const label = document.createElement('span');
        label.textContent = `▤  ${folder} · ${state.chats.filter(chat => chat.folder === folder).length}`; row.append(label);
        const actions = document.createElement('div');
        const assign = panelButton('Use for current chat', () => { const chat = selectedChat(); if (!chat) { toast('Open a chat first.'); return; } chat.folder = folder; persist(); toast(`Chat moved to ${folder}.`); renderPanelContent('folders'); });
        actions.append(assign); row.append(actions); root.append(row);
      }); return;
    }
    if (name === 'prompts') {
      root.append(panelButton('＋ Save a prompt', () => savePrompt()));
      state.prompts.forEach((promptItem, index) => {
        const card = document.createElement('div'); card.className = 'panel-card'; const title = document.createElement('h3'); title.textContent = promptItem.title || `Prompt ${index + 1}`; const body = document.createElement('p'); body.textContent = promptItem.text;
        const use = panelButton('Use prompt', () => { $('#messageInput').value = promptItem.text; resizeInput(); $('#messageInput').focus(); $('#panelDrawer').hidden = true; });
        const del = panelButton('Delete', () => { state.prompts.splice(index, 1); persist(); renderPanelContent('prompts'); });
        card.append(title, body, use, del); root.append(card);
      }); if (!state.prompts.length) root.append(emptyPanel('Save useful prompts so you can reuse them.')); return;
    }
    if (name === 'tasks') {
      root.append(panelButton('＋ Add task', () => openQuickDialog('task')));
      state.tasks.forEach(task => {
        const row = document.createElement('label'); row.className = `panel-item${task.done ? ' done' : ''}`;
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = !!task.done; check.addEventListener('change', () => { task.done = check.checked; persist(); renderPanelContent('tasks'); });
        const title = document.createElement('span'); title.className = 'panel-item-title'; title.textContent = task.text;
        const del = panelButton('×', () => { state.tasks = state.tasks.filter(item => item.id !== task.id); persist(); renderPanelContent('tasks'); });
        row.append(check, title, del); root.append(row);
      }); if (!state.tasks.length) root.append(emptyPanel('No tasks yet. Add a task to keep track of it here.')); return;
    }
    if (name === 'reminders') {
      root.append(panelButton('＋ Add reminder', () => openQuickDialog('reminder')));
      state.reminders.forEach(reminder => {
        const row = document.createElement('div'); row.className = 'panel-item'; const title = document.createElement('span'); title.className = 'panel-item-title';
        title.textContent = `${reminder.text} · ${new Date(reminder.when).toLocaleString()}`;
        const status = document.createElement('small'); status.textContent = reminder.done ? 'Done' : reminder.when <= Date.now() ? 'Due' : 'Scheduled'; status.style.color = reminder.done ? 'var(--success)' : 'var(--subtle)';
        const del = panelButton('×', () => { state.reminders = state.reminders.filter(item => item.id !== reminder.id); persist(); renderPanelContent('reminders'); });
        row.append(title, status, del); root.append(row);
      }); if (!state.reminders.length) root.append(emptyPanel('Reminders run only while this page is open. They are stored on this device.')); return;
    }
  }

  function panelButton(text, callback) { const button = document.createElement('button'); button.className = 'panel-action'; button.type = 'button'; button.textContent = text; button.addEventListener('click', callback); return button; }
  function emptyPanel(text) { const node = document.createElement('div'); node.className = 'panel-empty'; node.textContent = text; return node; }

  function openQuickDialog(kind) {
    const isReminder = kind === 'reminder';
    $('#quickTitle').textContent = isReminder ? 'Add reminder' : 'Add task';
    $('#quickLabel').firstChild.textContent = isReminder ? 'Reminder details (example: Revise chapter | in 30m)' : 'Task name';
    $('#quickInput').value = ''; $('#quickInput').placeholder = isReminder ? 'Call at 6 pm | in 30m' : 'What needs to be done?';
    $('#quickDialog').dataset.kind = kind; $('#quickDialog').showModal(); $('#quickInput').focus();
  }

  function saveQuickItem() {
    const value = $('#quickInput').value.trim(); if (!value) return;
    if ($('#quickDialog').dataset.kind === 'reminder') {
      const split = value.split('|'); const title = split[0].trim(); const timing = (split[1] || '').trim();
      let when = Date.now() + 10 * 60 * 1000;
      const match = timing.match(/in\s+(\d+)\s*(m|min|minutes?|h|hours?|d|days?)/i);
      if (match) { const n = Number(match[1]); const unit = match[2].toLowerCase(); when = Date.now() + n * (unit.startsWith('h') ? 3600000 : unit.startsWith('d') ? 86400000 : 60000); }
      else if (timing) { const parsed = Date.parse(timing); if (!Number.isNaN(parsed)) when = parsed; }
      state.reminders.push({ id: uid(), text: title, when, done: false, notified: false });
      toast('Reminder saved on this device. Keep ULTRON open for the alert.'); persist(); renderPanelContent('reminders');
    } else {
      state.tasks.unshift({ id: uid(), text: value, done: false, createdAt: Date.now() }); persist(); renderPanelContent('tasks');
    }
    $('#quickDialog').close();
  }

  function pollReminders() {
    const now = Date.now(); let changed = false;
    state.reminders.forEach(reminder => {
      if (!reminder.done && !reminder.notified && reminder.when <= now) {
        reminder.notified = true; changed = true; toast(`Reminder: ${reminder.text}`);
        if ('Notification' in window && Notification.permission === 'granted') new Notification('ULTRON reminder', { body: reminder.text });
      }
    });
    if (changed) { persist(); if (!$('#panelDrawer').hidden && state.currentPanel === 'reminders') renderPanelContent('reminders'); }
  }

  function savePrompt(text = '') {
    const content = text || $('#messageInput').value.trim();
    if (!content) { toast('Type a prompt first.'); return; }
    const title = prompt('Name this prompt:', content.slice(0, 32)); if (!title?.trim()) return;
    state.prompts.unshift({ id: uid(), title: title.trim(), text: content }); persist(); toast('Prompt saved.');
    if (!$('#panelDrawer').hidden && state.currentPanel === 'prompts') renderPanelContent('prompts');
  }

  function exportCurrentChat() {
    const chat = selectedChat(); if (!chat) { toast('There is no current chat to export.'); return; }
    const content = `# ${chat.title}\n\n` + chat.messages.map(message => `**${message.role === 'user' ? 'You' : 'ULTRON'}**\n\n${message.content || ''}`).join('\n\n---\n\n');
    downloadFile(`${slug(chat.title)}.md`, content, 'text/markdown;charset=utf-8');
  }

  function exportAllChats() {
    const payload = { exportedAt: new Date().toISOString(), chats: state.chats, folders: state.folders, prompts: state.prompts, tasks: state.tasks };
    downloadFile('ultron-workspace-export.json', JSON.stringify(payload, null, 2), 'application/json');
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function slug(value) { return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'ultron-chat'; }

  function openSettings() {
    $('#personalitySelect').value = state.settings.personality || 'ultron';
    $('#responseLength').value = state.settings.responseLength || 'concise';
    $('#customInstructions').value = state.settings.instructions || '';
    $('#memoryText').value = state.settings.memory || '';
    $('#speakReplies').checked = !!state.settings.speakReplies;
    populateVoices(); $('#voiceSelect').value = state.settings.voice || '';
    $('#settingsDialog').showModal();
  }

  function saveSettings() {
    state.settings = {
      personality: $('#personalitySelect').value, responseLength: $('#responseLength').value,
      instructions: $('#customInstructions').value.trim().slice(0, 3000), memory: $('#memoryText').value.trim().slice(0, 6000),
      speakReplies: $('#speakReplies').checked, voice: $('#voiceSelect').value
    };
    persist(); $('#settingsDialog').close(); toast('Settings saved on this device.');
  }

  function resetSettings() {
    state.settings = { personality: 'ultron', responseLength: 'concise', instructions: '', memory: '', speakReplies: false, voice: '' };
    persist(); openSettings(); toast('Settings reset.');
  }

  function populateVoices() {
    const select = $('#voiceSelect'); const current = select.value;
    if (!('speechSynthesis' in window)) return;
    const voices = speechSynthesis.getVoices(); select.replaceChildren(new Option('System default', ''));
    voices.forEach(voice => select.add(new Option(`${voice.name} (${voice.lang})`, voice.name)));
    select.value = current || state.settings.voice || '';
  }

  function speak(text) {
    if (!('speechSynthesis' in window)) { toast('Text-to-speech is not supported in this browser.'); return; }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 8000));
    const voices = speechSynthesis.getVoices(); const chosen = voices.find(voice => voice.name === (state.settings.voice || ''));
    if (chosen) utterance.voice = chosen;
    utterance.rate = 1; utterance.pitch = 1; speechSynthesis.speak(utterance);
  }

  function startVoiceInput() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { toast('Voice input is not supported here. Try Chrome.'); return; }
    if (state.recognition) { state.recognition.stop(); return; }
    const recognition = new Recognition(); state.recognition = recognition;
    recognition.lang = navigator.language || 'en-IN'; recognition.interimResults = true; recognition.continuous = false;
    $('#micBtn').classList.add('listening');
    let finalText = '';
    recognition.onresult = event => {
      let interim = ''; for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += transcript; else interim += transcript;
      }
      $('#messageInput').value = `${finalText}${interim}`; resizeInput();
    };
    recognition.onerror = event => toast(event.error === 'not-allowed' ? 'Microphone permission was denied.' : 'Voice input stopped.');
    recognition.onend = () => { state.recognition = null; $('#micBtn').classList.remove('listening'); $('#messageInput').focus(); };
    try { recognition.start(); } catch { state.recognition = null; $('#micBtn').classList.remove('listening'); toast('Could not start the microphone.'); }
  }

  function setToggle(button, value) { button.setAttribute('aria-pressed', String(value)); }

  function initEvents() {
    $('#newChatBtn').addEventListener('click', createChat);
    $('#newChatTopBtn').addEventListener('click', createChat);
    $('#openSidebar').addEventListener('click', openSidebar); $('#closeSidebar').addEventListener('click', closeSidebar); $('#mobileScrim').addEventListener('click', closeSidebar);
    $('#chatSearch').addEventListener('input', renderHistory); $('#clearSearch').addEventListener('click', () => { $('#chatSearch').value = ''; renderHistory(); });
    $$('.nav-item[data-panel]').forEach(button => button.addEventListener('click', () => { openPanel(button.dataset.panel); closeSidebar(); }));
    $('#closePanel').addEventListener('click', () => { $('#panelDrawer').hidden = true; $$('.nav-item[data-panel]').forEach(item => item.classList.remove('active')); });
    $('#settingsBtn').addEventListener('click', () => { openSettings(); closeSidebar(); }); $('#profileBtn').addEventListener('click', openSettings);
    $('#settingsForm').addEventListener('submit', event => { if (event.submitter?.value === 'save') saveSettings(); });
    $('#saveSettings').addEventListener('click', event => { event.preventDefault(); saveSettings(); });
    $('#resetSettings').addEventListener('click', resetSettings);
    $('#themeBtn').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next; localStorage.setItem(STORAGE.theme, next);
    });

    $('#exportAllBtn').addEventListener('click', () => { exportAllChats(); closeSidebar(); });
    $('#composerForm').addEventListener('submit', event => { event.preventDefault(); sendMessage(); });
    $('#messageInput').addEventListener('input', () => {
      resizeInput();
      if (/(^|\\s)@$/.test($('#messageInput').value)) {
        $('#attachmentMenu').hidden = true; $('#attachBtn').setAttribute('aria-expanded', 'false');
        $('#toolsMenu').hidden = false; $('#toolsBtn').setAttribute('aria-expanded', 'true');
      }
    });
    $('#messageInput').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage(); } });
    const closeComposerMenus = () => {
      $('#attachmentMenu').hidden = true; $('#toolsMenu').hidden = true;
      $('#attachBtn').setAttribute('aria-expanded', 'false'); $('#toolsBtn').setAttribute('aria-expanded', 'false');
    };
    $('#attachBtn').addEventListener('click', () => {
      const opening = $('#attachmentMenu').hidden; closeComposerMenus();
      $('#attachmentMenu').hidden = !opening; $('#attachBtn').setAttribute('aria-expanded', String(opening));
    });
    $('#toolsBtn').addEventListener('click', () => {
      const opening = $('#toolsMenu').hidden; closeComposerMenus();
      $('#toolsMenu').hidden = !opening; $('#toolsBtn').setAttribute('aria-expanded', String(opening));
    });
    $('#attachmentMenu').addEventListener('click', async event => {
      const button = event.target.closest('[data-attachment]'); if (!button) return;
      const action = button.dataset.attachment; closeComposerMenus();
      if (action === 'camera') $('#cameraInput').click();
      else if (action === 'photos') $('#photoInput').click();
      else if (action === 'files') $('#fileInput').click();
      else if (action === 'plugins') toast('Plugin integrations are not connected to this ULTRON build yet.');
    });
    ['cameraInput', 'photoInput', 'fileInput'].forEach(id => {
      $('#' + id).addEventListener('change', async event => { await handleFiles(event.target.files); event.target.value = ''; });
    });
    $('#toolsMenu').addEventListener('click', event => {
      const button = event.target.closest('[data-tool]'); if (!button || button.disabled) return;
      const input = $('#messageInput');
      input.value = input.value.replace(/(^|\\s)@$/, '$1');
      resizeInput();
      closeComposerMenus();
      if (button.dataset.tool === 'image') {
        state.imageMode = true; setToggle($('#imageModeBtn'), true); $('#messageInput').placeholder = 'Describe the image you want to create…'; $('#messageInput').focus();
      } else if (button.dataset.tool === 'research') {
        $('#modeSelect').value = 'research'; state.web = true; setToggle($('#webBtn'), true); toast('Deep research selected. Web search requires your search key.');
      } else if (button.dataset.tool === 'study') {
        $('#modeSelect').value = 'study'; toast('Study mode selected.');
      }
    });
    document.addEventListener('click', event => {
      if (!event.target.closest('.composer')) closeComposerMenus();
    });
    $('#webBtn').addEventListener('click', () => { state.web = !state.web; setToggle($('#webBtn'), state.web); toast(state.web ? 'Web search enabled. Tavily key required.' : 'Web search disabled.'); });
    $('#thinkBtn').addEventListener('click', () => { state.thinking = !state.thinking; setToggle($('#thinkBtn'), state.thinking); toast(state.thinking ? 'Reasoning model selected for next reply.' : 'Standard model selected.'); });
    $('#imageModeBtn').addEventListener('click', () => { state.imageMode = !state.imageMode; setToggle($('#imageModeBtn'), state.imageMode); $('#messageInput').placeholder = state.imageMode ? 'Describe the image you want to create…' : 'Message ULTRON…'; toast(state.imageMode ? 'Image mode on. Describe the image.' : 'Image mode off.'); });
    $('#micBtn').addEventListener('click', startVoiceInput);
    $$('.suggestion-card').forEach(button => button.addEventListener('click', () => { $('#messageInput').value = button.dataset.prompt || ''; resizeInput(); sendMessage(); }));
    $('#quickSave').addEventListener('click', event => { event.preventDefault(); saveQuickItem(); });
    $('#quickDialog').addEventListener('close', () => { $('#quickInput').value = ''; });
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); createChat(); }
      if (event.key === 'Escape') { closeSidebar(); $('#panelDrawer').hidden = true; }
    });
    $('#messageInput').addEventListener('paste', async event => {
      const items = Array.from(event.clipboardData?.items || []).filter(item => item.type.startsWith('image/'));
      if (!items.length) return; event.preventDefault();
      const files = items.map(item => item.getAsFile()).filter(Boolean); await handleFiles(files);
    });
  }

  function initTheme() {
    const theme = localStorage.getItem(STORAGE.theme) || 'light'; document.documentElement.dataset.theme = theme;
  }

  function init() {
    initTheme(); initEvents();
    if (!Array.isArray(state.chats)) state.chats = [];
    if (!selectedChat() && state.chats.length) state.selectedId = state.chats[0].id;
    renderHistory(); renderWorkspace(); populateVoices();
    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = populateVoices;
    checkConnection(); setInterval(checkConnection, 60000);
    pollReminders(); state.remindersTimer = setInterval(pollReminders, 15000);
  }

  init();
})();
