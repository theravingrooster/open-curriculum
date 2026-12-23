// Guide study tools: Test Yourself, margin notes, and progress export/import.
(function () {
  const READ_KEY = 'oc-read-slugs';
  const LAST_KEY = 'oc-last-slug';
  const NOTES_KEY = 'oc-notes';

  function loadRead() {
    try {
      const raw = localStorage.getItem(READ_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function saveRead(slugs) {
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(slugs));
    } catch (e) { /* private browsing */ }
  }

  function loadLast() {
    try {
      return localStorage.getItem(LAST_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function saveLast(slug) {
    if (!slug) return;
    try {
      localStorage.setItem(LAST_KEY, slug);
    } catch (e) { /* private browsing */ }
  }

  function loadNotes() {
    try {
      const raw = localStorage.getItem(NOTES_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out = {};
      Object.keys(parsed).forEach((slug) => {
        if (typeof parsed[slug] === 'string' && parsed[slug]) out[slug] = parsed[slug];
      });
      return out;
    } catch (e) {
      return {};
    }
  }

  function saveNotes(notes) {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    } catch (e) { /* private browsing */ }
  }

  function currentSlug() {
    const page = document.querySelector('[data-reading-page]');
    return page ? page.getAttribute('data-reading-page') : '';
  }

  function noteField() {
    return document.querySelector('[data-note-field]');
  }

  function setNoteOpen(open) {
    const field = noteField();
    if (!field) return;
    field.hidden = !open;
    document.querySelectorAll('[data-note-toggle]').forEach((btn) => {
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.classList.toggle('is-open', open);
    });
    if (open) field.focus();
  }

  function persistNote() {
    const field = noteField();
    const slug = currentSlug();
    if (!field || !slug) return;
    const notes = loadNotes();
    const text = field.value;
    if (text) notes[slug] = text;
    else delete notes[slug];
    saveNotes(notes);
  }

  function restoreNote() {
    const field = noteField();
    const slug = currentSlug();
    if (!field || !slug) return;
    const notes = loadNotes();
    field.value = notes[slug] || '';
    if (field.value) setNoteOpen(true);
  }

  function download(filename, text, type) {
    const blob = new Blob([text], { type: type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportPayload() {
    return {
      version: 1,
      read: loadRead(),
      last: loadLast(),
      notes: loadNotes(),
    };
  }

  function toMarkdown(payload) {
    const lines = ['# Open Curriculum study export', '', '## Read', ''];
    (payload.read || []).forEach((slug) => lines.push(`- ${slug}`));
    lines.push('', '## Last', '', payload.last || '', '', '## Notes', '');
    Object.keys(payload.notes || {}).sort().forEach((slug) => {
      lines.push(`### ${slug}`, '', payload.notes[slug], '');
    });
    return lines.join('\n').replace(/\n+$/, '\n');
  }

  function parseMarkdown(text) {
    const src = String(text || '').replace(/\r/g, '');
    const read = [];
    const notes = {};
    let last = '';
    let section = '';
    let noteSlug = '';
    let noteLines = [];
    function flushNote() {
      if (!noteSlug) return;
      const body = noteLines.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
      if (body) notes[noteSlug] = body;
      noteSlug = '';
      noteLines = [];
    }
    src.split('\n').forEach((line) => {
      if (line === '## Read') { flushNote(); section = 'read'; return; }
      if (line === '## Last') { flushNote(); section = 'last'; return; }
      if (line === '## Notes') { flushNote(); section = 'notes'; return; }
      if (section === 'notes' && line.startsWith('### ')) {
        flushNote();
        noteSlug = line.slice(4).trim();
        return;
      }
      if (section === 'read' && line.startsWith('- ')) {
        const slug = line.slice(2).trim();
        if (slug) read.push(slug);
        return;
      }
      if (section === 'last' && line.trim() && !last) {
        last = line.trim();
        return;
      }
      if (section === 'notes' && noteSlug) noteLines.push(line);
    });
    flushNote();
    return { read, last, notes };
  }

  function applyImport(payload) {
    const read = Array.isArray(payload.read) ? payload.read.filter((s) => typeof s === 'string') : [];
    const notes = {};
    const rawNotes = payload.notes && typeof payload.notes === 'object' && !Array.isArray(payload.notes)
      ? payload.notes
      : {};
    Object.keys(rawNotes).forEach((slug) => {
      if (typeof rawNotes[slug] === 'string' && rawNotes[slug]) notes[slug] = rawNotes[slug];
    });
    saveRead(read);
    saveNotes(notes);
    if (typeof payload.last === 'string' && payload.last) saveLast(payload.last);
    window.location.reload();
  }

  document.addEventListener('click', (e) => {
    const q = e.target.closest('.test-yourself-q');
    if (q) {
      const id = q.getAttribute('aria-controls');
      const answer = id ? document.getElementById(id) : null;
      if (!answer) return;
      const open = q.getAttribute('aria-expanded') === 'true';
      q.setAttribute('aria-expanded', open ? 'false' : 'true');
      answer.hidden = open;
      const hint = q.querySelector('.test-yourself-hint');
      if (hint) hint.textContent = open ? 'SHOW ANSWER' : 'HIDE ANSWER';
      return;
    }

    const noteBtn = e.target.closest('[data-note-toggle]');
    if (noteBtn) {
      const field = noteField();
      setNoteOpen(field ? field.hidden : true);
      return;
    }

    if (e.target.closest('[data-study-export]')) {
      const formats = document.querySelector('[data-study-export-formats]');
      if (formats) formats.hidden = !formats.hidden;
      return;
    }
    if (e.target.closest('[data-study-export-json]')) {
      download('open-curriculum-study.json', JSON.stringify(exportPayload(), null, 2), 'application/json');
      return;
    }
    if (e.target.closest('[data-study-export-md]')) {
      download('open-curriculum-study.md', toMarkdown(exportPayload()), 'text/markdown');
      return;
    }
    if (e.target.closest('[data-study-import]')) {
      const input = document.querySelector('[data-study-import-file]');
      if (input) input.click();
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target && e.target.matches('[data-note-field]')) persistNote();
  });

  const importFile = document.querySelector('[data-study-import-file]');
  if (importFile) {
    importFile.addEventListener('change', () => {
      const file = importFile.files && importFile.files[0];
      importFile.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        const name = (file.name || '').toLowerCase();
        try {
          if (name.endsWith('.md') || /^\s*# Open Curriculum study export/.test(text)) {
            applyImport(parseMarkdown(text));
            return;
          }
          applyImport(JSON.parse(text));
        } catch (err) {
          window.alert('That file could not be imported.');
        }
      };
      reader.readAsText(file);
    });
  }

  document.querySelectorAll('details.test-yourself').forEach((block) => {
    const cue = block.querySelector('.test-yourself-cue');
    const syncCue = () => {
      if (cue) cue.textContent = block.open ? '−' : '+';
    };
    block.addEventListener('toggle', syncCue);
    syncCue();
  });

  restoreNote();
})();
