function createAlertCenter(onSnapshot) {
  const api = window.goldenHandAdmin;
  const el = (id) => document.getElementById(id);
  const admin = () => window.currentAdminAccess?.role === 'SUPER_ADMIN';
  const feeds = new Map();
  let track = createFeedTracker();
  const panel = el('alert-panel'),
    volume = el('alert-volume'),
    history = el('alert-history'),
    toast = el('alert-toast');
  const sounds = [new Audio('assets/inbox.wav'), new Audio('assets/dispatch.wav')];
  let unread = 0,
    expire,
    flush,
    pending = new Map();
  volume.value = localStorage.getItem('gh-alert-volume') ?? 100;
  function level() {
    el('alert-level').textContent = volume.value + '%';
    sounds.forEach((audio, i) => (audio.volume = (Number(volume.value) / 100) * (i ? 1 : 0.65)));
  }
  level();
  volume.oninput = () => {
    level();
    localStorage.setItem('gh-alert-volume', volume.value);
  };
  function play(loud) {
    if (!Number(volume.value) || (!loud && !sounds[1].paused)) return;
    sounds.forEach((s) => s.pause());
    const clip = sounds[+loud];
    clip.currentTime = 0;
    clip.play().catch(() => (el('alert-level').textContent = 'Audio unavailable'));
  }
  el('alert-test').onclick = () => play(true);
  function open(kind) {
    if (!admin() || !Object.hasOwn(alertTypes, kind)) return;
    panel.hidden = toast.hidden = true;
    const tab = alertTypes[kind][2];
    if (tab === 'webleads') window.filterWebLeads('ALL');
    window.switchTab(tab);
    const field = document.querySelector('#section-' + tab + ' .list-find');
    if (field) {
      field.value = '';
      field.oninput();
    }
    document.getElementById('section-' + tab)?.parentElement.scrollTo(0, 0);
  }
  api?.onAlertClick?.(open);
  function count() {
    el('alert-count').textContent = unread > 99 ? '99+' : unread;
    el('alert-count').hidden = !unread;
  }
  el('alert-bell').onclick = () => {
    panel.hidden = !panel.hidden;
    unread = 0;
    count();
    toast.hidden = true;
  };
  el('alert-clear').onclick = () => {
    history.replaceChildren();
    unread = 0;
    count();
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#alert-center')) panel.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') panel.hidden = toast.hidden = true;
  });
  function deliver() {
    flush = null;
    if (!admin()) return;
    const entries = [...pending].sort(([a], [b]) => Number(!!alertTypes[a][3]) - Number(!!alertTypes[b][3]));
    pending.clear();
    for (const [kind, total] of entries) {
      const [title, body, , urgent] = alertTypes[kind];
      const heading = title + (total > 1 ? ' × ' + total : '');
      const row = document.createElement('button');
      const t = document.createElement('time');
      t.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const label = document.createElement('b');
      label.textContent = heading;
      row.append(t, label, body);
      row.onclick = () => open(kind);
      history.prepend(row);
      if (history.children.length > 50) history.lastChild.remove();
      if (panel.hidden) unread += total;
      const link = row.cloneNode(true);
      link.onclick = row.onclick;
      toast.replaceChildren(link);
      toast.hidden = !panel.hidden;
      toast.classList.toggle('priority', !!urgent);
      api?.notifyAdmin?.(kind, total);
      api?.sendScreen?.('operations', { alert: { title: heading, body, urgent: !!urgent, at: Date.now() } });
    }
    count();
    play(entries.some(([kind]) => alertTypes[kind][3]));
    clearTimeout(expire);
    expire = setTimeout(() => (toast.hidden = true), 8500);
  }
  function enqueue(kind) {
    if (!admin()) return;
    pending.set(kind, (pending.get(kind) || 0) + 1);
    if (!flush) flush = setTimeout(deliver, 300);
  }
  function listen(key, source, render, fail) {
    if (!admin()) return;
    feeds.get(key)?.();
    let rendered = false;
    const stop = onSnapshot(
      source,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!admin() || feeds.get(key) !== stop) return;
        track(key, snapshot).forEach(enqueue);
        if (!rendered || !snapshot.docChanges || snapshot.docChanges().length) render(snapshot);
        rendered = true;
      },
      (error) => {
        if (feeds.get(key) !== stop) return;
        feeds.delete(key);
        if (fail) fail(error);
        else {
          console.error(error);
          window.showToast?.('Could not sync ' + key + '. Please retry.', 'error');
        }
      },
    );
    feeds.set(key, stop);
  }
  function session() {
    feeds.forEach((stop) => stop());
    feeds.clear();
    track = createFeedTracker();
    pending.clear();
    clearTimeout(expire);
    clearTimeout(flush);
    flush = null;
    sounds.forEach((s) => s.pause());
    history.replaceChildren();
    unread = 0;
    count();
    toast.hidden = panel.hidden = true;
    el('alert-center').hidden = !admin();
    api?.clearAdminAlerts?.();
  }
  return { listen, session, enqueue, watching: (key) => feeds.has(key) };
}
