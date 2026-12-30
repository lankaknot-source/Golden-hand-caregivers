function startConsole(helpers) {
  const api = window.goldenHandAdmin;
  const $ = (id) => document.getElementById(id);
  const admin = () => window.currentAdminAccess?.role === 'SUPER_ADMIN';
  let data,
    screens = [],
    focus,
    selectionVersion = 0,
    selected = 0,
    timer,
    actions = [],
    jobs = null;
  const menu = $('people-results'),
    input = $('people-search'),
    panel = $('display-panel');
  const connected = (key) => screens.some((d) => d.view === key);
  const hide = () => {
    menu.hidden = true;
    menu.replaceChildren();
    actions = [];
  };
  function publish() {
    if (!admin() || !data || !api?.sendScreen || !screens.some((d) => d.view)) return;
    const alerts = $('badge-alerts');
    const manual = Object.values(window.allManualAssignments || {})
      .filter((b) => ['ACTIVE', 'COMPLETED'].includes(b.status))
      .map((b) => ({ ...b, manual: true }));
    const snapshot = data.build(
      window.allUsersDataMap,
      [...(jobs || []), ...manual],
      window.liveLocationDataMap,
      focus,
      alerts.classList.contains('hidden') ? 0 : Number(alerts.textContent) || 0,
      Date.now(),
      $('map-names').checked,
    );
    snapshot.map.selectionVersion = selectionVersion;
    for (const key of ['operations', 'map']) {
      if (connected(key))
        api.sendScreen(key, { ...snapshot[key], online: navigator.onLine, loading: jobs === null });
    }
  }
  function refresh() {
    if (!admin() || timer) return;
    timer = setTimeout(() => {
      timer = null;
      publish();
    }, 250);
  }
  function locate(id) {
    if (!admin()) return false;
    const user = window.allUsersDataMap[id];
    if (!user) return false;
    const pos = data.coords(user, window.liveLocationDataMap);
    if (!pos) return false;
    if (!connected('map')) return false;
    selectionVersion++;
    focus = id;
    publish();
    return true;
  }
  function search() {
    const q = input.value.trim();
    if (!q || !admin()) return hide();
    const people = Object.values(window.allUsersDataMap).filter(
      (u) =>
        !u.deleted &&
        (!window.manualStaffSelectionMode || ['CAREGIVER', 'NURSE'].includes(u.role)) &&
        matchesPerson(u, q, data.staffCode(u)),
    );
    menu.replaceChildren();
    menu.hidden = false;
    actions = [];
    const label = document.createElement('small');
    label.textContent = people.length
      ? people.length + ' matches' + (people.length > 100 ? ' · First 100 shown' : '')
      : 'No matching people';
    menu.append(label);
    selected = Math.min(selected, Math.max(0, Math.min(100, people.length) - 1));
    people.slice(0, 100).forEach((u, i) => {
      const row = document.createElement('div');
      const avatar = document.createElement('b');
      avatar.textContent = String(u.name || u.fullName || '?')
        .trim()
        .split(/\s+/)
        .map((t) => t[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
      row.append(avatar);
      row.className = 'person' + (i === selected ? ' chosen' : '');
      const open = document.createElement('button');
      open.textContent = u.name || u.fullName || 'Unnamed';
      const sub = document.createElement('small');
      sub.textContent = [
        helpers.isNurseProfile(u) ? 'Nurse' : u.role,
        data.staffCode(u),
        helpers.getUserDistrict(u),
      ]
        .filter(Boolean)
        .join(' · ');
      open.append(sub);
      row.append(open);
      open.onclick = () => {
        hide();
        if (admin()) window.openReviewModal(u.id);
      };
      actions.push(open);
      const pos = data.coords(u, window.liveLocationDataMap);
      if (
        pos &&
        (u.role === 'CLIENT' ||
          (['NURSE', 'CAREGIVER'].includes(u.role) && (helpers.isApprovedStaff(u) || u.isBusy)))
      ) {
        const map = document.createElement('button');
        map.textContent = 'Show on map';
        map.onclick = () => {
          hide();
          if (admin() && !locate(u.id)) window.focusUserOnMap(pos[1], pos[0], u.id);
        };
        row.append(map);
      }
      menu.append(row);
    });
  }
  input.oninput = () => {
    selected = 0;
    search();
  };
  input.onfocus = search;
  input.onkeydown = (e) => {
    if (e.key === 'Escape') {
      hide();
      input.blur();
      return;
    }
    if (!actions.length) return;
    if (e.key === 'Enter') return actions[selected].click();
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    actions[selected].parentNode.classList.remove('chosen');
    selected = (selected + (e.key === 'ArrowUp' ? -1 : 1) + actions.length) % actions.length;
    const row = actions[selected].parentNode;
    row.classList.add('chosen');
    row.scrollIntoView({ block: 'nearest' });
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      panel.hidden = true;
      hide();
    }
    if (admin() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#people-box')) hide();
    if (!e.target.closest('#screen-box')) panel.hidden = true;
  });
  let capturing = false;
  async function preview() {
    if (capturing || !admin() || !connected('map') || !$('map-card').offsetWidth) return;
    capturing = true;
    try {
      const frame = await api.mapPreview?.();
      if (frame && admin() && connected('map')) {
        $('map-preview').src = frame;
        $('map-preview').hidden = false;
      }
    } catch (error) {
      console.warn('Map preview unavailable', error);
    } finally {
      capturing = false;
    }
  }
  setInterval(preview, 5000);
  new ResizeObserver(preview).observe($('map-card'));
  $('card-manage').onclick = () => $('display-button').click();
  function update(list) {
    if (!admin()) return;
    screens = list;
    const external = list.filter((d) => !d.main);
    const count = external.filter((d) => d.view).length;
    $('display-button').textContent = count
      ? '●  ' + count + ' display' + (count > 1 ? 's' : '') + ' live'
      : 'Manage displays';
    $('display-note').textContent = external.length
      ? 'Choose a different screen for each view.'
      : 'Connect screens and choose Extend in Windows.';
    ['map', 'operations'].forEach((key, i) => {
      const select = $('output-' + key);
      select.replaceChildren(new Option('Off', ''));
      external.forEach((d, j) =>
        select.add(
          new Option(j + 1 + ' · ' + (d.label || 'Display') + '  ' + d.width + ' × ' + d.height, d.id),
        ),
      );
      select.value = external.find((d) => d.view === key)?.id ?? (count ? '' : (external[i]?.id ?? ''));
    });
    $('map-card').hidden = !count;
    $('map-connection').textContent = connected('map') ? '●  Live Map connected' : '○  Live Map off';
    $('ops-connection').textContent = connected('operations')
      ? '●  Live Operations connected'
      : '○  Live Operations off';
    if (!connected('map')) $('map-preview').hidden = true;
    publish();
    preview();
  }
  $('display-button').onclick = async () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) update(await api.listScreens());
  };
  async function apply(stop) {
    const value = (key) => (stop || !$('output-' + key).value ? null : Number($('output-' + key).value));
    try {
      update(await api.setScreens({ map: value('map'), operations: value('operations') }));
      panel.hidden = true;
    } catch (e) {
      $('display-note').textContent = e.message;
    }
  }
  $('apply-displays').onclick = () => apply(false);
  $('stop-displays').onclick = () => apply(true);
  $('map-names').onchange = () => {
    $('map-privacy').textContent = $('map-names').checked
      ? 'Staff names visible on map'
      : 'Full screen · Personal names hidden';
    $('map-preview').hidden = true;
    publish();
  };
  $('reset-focus').onclick = () => {
    selectionVersion++;
    focus = null;
    publish();
  };
  api?.onScreens?.(update);
  setInterval(publish, 15000);
  window.addEventListener('offline', publish);
  window.addEventListener('online', publish);
  // Keep each list filter active as Firebase replaces the rows.
  for (const body of document.querySelectorAll(
    'main tbody:not(#pending-table-body),#caregiver-checkboxes,#supplier-caregiver-checkboxes,#ops-job-list,#ops-busy-caregivers,#ops-completed-jobs',
  )) {
    const field = document.createElement('input');
    field.type = 'search';
    field.className = 'list-find';
    field.placeholder = 'Search this list…';
    field.setAttribute('aria-label', 'Search ' + body.id.replaceAll('-', ' '));
    (body.closest('table') || body).before(field);
    const filter = () => {
      const query = field.value.trim().toLowerCase();
      for (const row of body.children)
        row.classList.toggle('no-match', !!query && !row.textContent.toLowerCase().includes(query));
    };
    field.oninput = filter;
    new MutationObserver(() => {
      if (field.value) filter();
    }).observe(body, { childList: true });
  }
  return {
    locate,
    refresh,
    bookings(list) {
      if (admin()) {
        jobs = list;
        refresh();
      }
    },
    session() {
      hide();
      input.value = '';
      focus = null;
      jobs = null;
      screens = [];
      panel.hidden = true;
      $('map-card').hidden = $('map-preview').hidden = true;
      $('map-preview').removeAttribute('src');
      $('map-names').checked = false;
      $('map-privacy').textContent = 'Full screen · Personal names hidden';
      data = admin() ? makeBoardData(helpers) : null;
      $('people-box').hidden = !admin();
      $('screen-box').hidden = !admin() || !api?.listScreens;
      document.querySelectorAll('.list-find').forEach((el) => {
        el.value = '';
        el.oninput();
      });
      if (api?.listScreens) api.setScreens({}).then(update);
    },
  };
}
