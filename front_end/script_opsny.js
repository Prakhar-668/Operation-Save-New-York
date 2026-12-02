(() => {
  'use strict';

  // Exact constants mirrored from server/utils/constants.js
  const STAGES = ['Reported', 'Reviewed', 'Prioritised', 'Dispatched', 'In Progress', 'Resolved'];
  const CATEGORIES = ['Fire', 'Medical', 'Crime', 'Traffic', 'Natural Disaster', 'Infrastructure', 'Hazmat', 'Other'];
  const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];
  const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
  const BOROUGHS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island', 'Other'];
  const TEAM_TYPES = ['Fire', 'Medical', 'Police', 'Rescue', 'Hazmat', 'Utility', 'General'];
  const TEAM_STATUSES = ['Available', 'Dispatched', 'Busy', 'Offline'];

  // Geographic sector anchor centers on the SVG canvas (viewBox 680x380)
  const BOROUGH_SVG_CENTERS = {
    Manhattan: { x: 238, y: 155 },
    Brooklyn: { x: 310, y: 292 },
    Queens: { x: 445, y: 185 },
    Bronx: { x: 372, y: 68 },
    'Staten Island': { x: 108, y: 304 },
    Other: { x: 540, y: 310 },
  };

  const state = {
    apiOnline: false,
    googleOAuthConfigured: false,
    currentUser: null,
    workspaceRole: 'Reporter',
    coordSubTab: 'incidents',
    respSubTab: 'incidents',
    modalRole: 'Reporter',
    reporterAuthMode: 'login',

    incidents: [],
    incidentsMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    overviewIncidents: [],
    incidentFilters: { status: '', category: '', severity: '', priority: '', borough: '', page: 1, limit: 20 },
    selectedIncidentId: null,
    selectedIncidentDetail: null,

    teams: [],
    teamsMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    allTeams: [],
    teamFilters: { status: '', teamType: '', isActive: '', page: 1, limit: 20 },

    assignments: [],
    assignmentsMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    assignmentFilters: { status: '', team: '', page: 1, limit: 20 },

    users: [],
    usersMeta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    respondersList: [],
    userFilters: { role: '', isActive: '', search: '', page: 1, limit: 20 },

    dismissedSevereIds: new Set(),
    knownSevereIds: new Set(),
    profileDirty: false,
    pollTimer: null,
    isSyncing: false,
  };

  function resetAllFilters() {
    state.incidentFilters = { status: '', category: '', severity: '', priority: '', borough: '', page: 1, limit: 20 };
    state.teamFilters = { status: '', teamType: '', isActive: '', page: 1, limit: 20 };
    state.assignmentFilters = { status: '', team: '', page: 1, limit: 20 };
    state.userFilters = { role: '', isActive: '', search: '', page: 1, limit: 20 };

    $$('#incident-status-filters .filter-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.statusFilter === '');
    });
    ['#filter-category', '#filter-severity', '#filter-priority', '#filter-borough',
     '#coord-team-filter-status', '#coord-team-filter-type', '#coord-team-filter-active',
     '#coord-assign-filter-status', '#coord-assign-filter-team', '#resp-assign-filter-status',
     '#coord-user-search', '#coord-user-filter-role', '#coord-user-filter-active'].forEach((sel) => {
      const el = $(sel);
      if (el) el.value = '';
    });
  }

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  // =========================================================
  // Utilities: Escaping, Dates, Formatting, Map Coordinates
  // =========================================================

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shortId(id) {
    if (!id) return '--';
    const str = String(id);
    return str.length > 8 ? `#${str.slice(-6).toUpperCase()}` : `#${str}`;
  }

  function formatDateTime(iso) {
    if (!iso) return '--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--';
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatTimeAgo(iso) {
    if (!iso) return '';
    const diffMs = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(diffMs) || diffMs < 0) return 'just now';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i += 1) {
      h = (h * 31 + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  function getIncidentSvgPoint(inc) {
    const coords = inc?.location?.coordinates;
    if (
      coords &&
      typeof coords.lat === 'number' &&
      typeof coords.lng === 'number' &&
      !Number.isNaN(coords.lat) &&
      !Number.isNaN(coords.lng)
    ) {
      // Project NYC lat (40.49..40.92) & lng (-74.26..-73.70) onto SVG 680x380
      const nx = (coords.lng - -74.26) / (-73.70 - -74.26);
      const ny = (40.92 - coords.lat) / (40.92 - 40.49);
      const x = Math.max(36, Math.min(644, Math.round(45 + nx * 555)));
      const y = Math.max(24, Math.min(356, Math.round(22 + ny * 333)));
      return { x, y };
    }

    const borough = inc?.location?.borough || 'Other';
    const center = BOROUGH_SVG_CENTERS[borough] || BOROUGH_SVG_CENTERS.Other;
    const h = hashString(String(inc._id || inc.title || 'osny'));
    const dx = (h % 37) - 18;
    const dy = ((Math.floor(h / 37)) % 33) - 16;
    return { x: center.x + dx, y: center.y + dy };
  }

  function getTeamSvgPoint(team) {
    const base = String(team?.baseLocation || '').toLowerCase();
    let borough = 'Other';
    for (const b of BOROUGHS) {
      if (base.includes(b.toLowerCase())) {
        borough = b;
        break;
      }
    }
    const center = BOROUGH_SVG_CENTERS[borough] || BOROUGH_SVG_CENTERS.Manhattan;
    const h = hashString(String(team?._id || team?.name || 'team'));
    const dx = (h % 45) - 22;
    const dy = ((Math.floor(h / 45)) % 39) - 19;
    return { x: center.x + dx, y: center.y + dy };
  }

  // =========================================================
  // HTTP API Client
  // =========================================================

  async function apiRequest(path, { method = 'GET', body } = {}) {
    const headers = {};
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(path, {
      method,
      headers,
      body: payload,
      credentials: 'include',
    });

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      if (
        res.status === 401 &&
        state.currentUser &&
        !path.startsWith('/api/auth/login') &&
        !path.startsWith('/api/auth/register') &&
        path !== '/api/users/me/password'
      ) {
        handleSessionExpired();
      }
      const err = new Error(json?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.errors = Array.isArray(json?.errors) ? json.errors : null;
      throw err;
    }

    return json;
  }

  function formatErrorHtml(err) {
    const details = err?.errors?.length
      ? `<ul>${err.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>`
      : '';
    return `<strong>${escapeHtml(err?.message || 'Operation failed')}</strong>${details}`;
  }

  function showFormError(selector, err) {
    const box = $(selector);
    if (!box) return;
    if (!err) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.innerHTML = formatErrorHtml(err);
    box.classList.remove('hidden');
  }

  function buildQueryString(params) {
    const sp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        sp.set(k, String(v));
      }
    });
    const qs = sp.toString();
    return qs ? `?${qs}` : '';
  }

  // =========================================================
  // Notifications & Severe Banner
  // =========================================================

  function pushToast({ title, body, variant = 'info' }) {
    const container = $('#toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast-item ${
      variant === 'severe' ? 'toast-severe' : variant === 'success' ? 'toast-success' : ''
    }`;
    el.innerHTML = `
      <div class="toast-title">
        <span>${escapeHtml(title)}</span>
        <span class="mono-small">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div class="toast-body">${escapeHtml(body)}</div>
    `;
    container.prepend(el);

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(16px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 5500);
  }

  function updateSevereBanner() {
    const banner = $('#severe-flash-banner');
    const textEl = $('#severe-flash-text');
    if (!banner || !textEl) return;

    const severeList = state.overviewIncidents.filter(
      (i) =>
        i.status !== 'Resolved' &&
        (i.severity === 'Critical' || i.priority === 'Urgent') &&
        !state.dismissedSevereIds.has(i._id)
    );

    if (severeList.length === 0) {
      banner.classList.add('hidden');
      banner.dataset.incidentId = '';
      return;
    }

    const top = severeList[0];
    banner.dataset.incidentId = top._id;
    textEl.textContent = `${shortId(top._id)}: ${top.title} (${top.location?.borough || 'NYC'}) — Status: ${top.status}`;
    banner.classList.remove('hidden');

    // Notify only when a new critical/urgent incident enters knownSevereIds
    severeList.forEach((inc) => {
      if (!state.knownSevereIds.has(inc._id)) {
        state.knownSevereIds.add(inc._id);
        pushToast({
          title: `CRITICAL ALERT (${shortId(inc._id)})`,
          body: `${inc.title} • ${inc.location?.borough || 'NYC'}`,
          variant: 'severe',
        });
      }
    });
  }

  // =========================================================
  // Data Synchronization
  // =========================================================

  async function checkApiHealth() {
    try {
      await apiRequest('/api/health');
      state.apiOnline = true;
    } catch {
      state.apiOnline = false;
    }
    renderApiStatus();
  }

  async function loadIncidentDetail(incidentId) {
    if (!incidentId || !state.currentUser) {
      state.selectedIncidentDetail = null;
      return;
    }
    try {
      const res = await apiRequest(`/api/incidents/${incidentId}`);
      state.selectedIncidentDetail = res.data.incident;
    } catch {
      state.selectedIncidentDetail =
        state.incidents.find((i) => i._id === incidentId) ||
        state.overviewIncidents.find((i) => i._id === incidentId) ||
        null;
    }
  }

  async function syncAllData({ silent = false } = {}) {
    if (state.isSyncing) return;
    state.isSyncing = true;

    try {
      await checkApiHealth();

      if (!state.currentUser) {
        state.incidents = [];
        state.overviewIncidents = [];
        state.teams = [];
        state.allTeams = [];
        state.assignments = [];
        state.users = [];
        state.respondersList = [];
        state.selectedIncidentId = null;
        state.selectedIncidentDetail = null;
        renderAll();
        return;
      }

      const role = state.currentUser.role;
      const incQs = buildQueryString(state.incidentFilters);
      const hasIncFilter = Boolean(
        state.incidentFilters.status ||
          state.incidentFilters.category ||
          state.incidentFilters.severity ||
          state.incidentFilters.priority ||
          state.incidentFilters.borough ||
          state.incidentFilters.page > 1
      );

      const tasks = [apiRequest(`/api/incidents${incQs}`)];
      if (hasIncFilter) {
        tasks.push(apiRequest('/api/incidents?limit=100'));
      } else {
        tasks.push(Promise.resolve(null));
      }

      if (role === 'Coordinator' || role === 'Responder') {
        const teamQs = buildQueryString(state.teamFilters);
        const assignQs = buildQueryString(state.assignmentFilters);
        tasks.push(apiRequest(`/api/teams${teamQs}`));
        tasks.push(apiRequest('/api/teams?limit=100'));
        tasks.push(apiRequest(`/api/assignments${assignQs}`));
      } else {
        tasks.push(Promise.resolve(null), Promise.resolve(null), Promise.resolve(null));
      }

      if (role === 'Coordinator') {
        const userQs = buildQueryString(state.userFilters);
        tasks.push(apiRequest(`/api/users${userQs}`));
        tasks.push(apiRequest('/api/users?role=Responder&isActive=true&limit=100'));
      } else {
        tasks.push(Promise.resolve(null), Promise.resolve(null));
      }

      const [incRes, overviewRes, teamsRes, allTeamsRes, assignRes, usersRes, respondersRes] =
        await Promise.all(tasks);

      state.incidents = incRes?.data?.incidents || [];
      state.incidentsMeta = incRes?.meta || { page: 1, limit: 20, total: state.incidents.length, totalPages: 1 };

      if (overviewRes?.data?.incidents) {
        state.overviewIncidents = overviewRes.data.incidents;
      } else if (state.incidentsMeta.total > state.incidents.length) {
        const fullRes = await apiRequest('/api/incidents?limit=100');
        state.overviewIncidents = fullRes?.data?.incidents || state.incidents;
      } else {
        state.overviewIncidents = state.incidents;
      }

      state.teams = teamsRes?.data?.teams || [];
      state.teamsMeta = teamsRes?.meta || { page: 1, limit: 20, total: state.teams.length, totalPages: 1 };
      state.allTeams = allTeamsRes?.data?.teams || state.teams;

      state.assignments = assignRes?.data?.assignments || [];
      state.assignmentsMeta = assignRes?.meta || { page: 1, limit: 20, total: state.assignments.length, totalPages: 1 };

      state.users = usersRes?.data?.users || [];
      state.usersMeta = usersRes?.meta || { page: 1, limit: 20, total: state.users.length, totalPages: 1 };
      state.respondersList = respondersRes?.data?.users || [];

      const existsInFeed =
        state.selectedIncidentId &&
        (state.incidents.some((i) => i._id === state.selectedIncidentId) ||
          state.overviewIncidents.some((i) => i._id === state.selectedIncidentId));

      if (!existsInFeed) {
        state.selectedIncidentId = state.incidents[0]?._id || state.overviewIncidents[0]?._id || null;
      }

      if (state.selectedIncidentId) {
        await loadIncidentDetail(state.selectedIncidentId);
      } else {
        state.selectedIncidentDetail = null;
      }

      const syncLabel = $('#last-sync-label');
      if (syncLabel) {
        syncLabel.textContent = `Synced ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}`;
      }

      updateSevereBanner();
      renderAll();
    } catch (err) {
      if (err.status === 401) {
        handleSessionExpired();
      } else if (!silent) {
        pushToast({ title: 'Sync Error', body: err.message, variant: 'severe' });
      }
    } finally {
      state.isSyncing = false;
    }
  }

  function handleSessionExpired() {
    if (!state.currentUser) return;
    state.currentUser = null;
    state.profileDirty = false;
    resetAllFilters();
    stopPolling();
    renderAll();
    pushToast({
      title: 'Session Required',
      body: 'Your session ended or expired. Please sign in again.',
    });
  }

  async function refreshMyProfile() {
    if (!state.currentUser?._id) return;
    try {
      const res = await apiRequest(`/api/users/${state.currentUser._id}`);
      state.currentUser = res.data.user;
      state.profileDirty = false;
      renderProfileDesk(true);
      renderAuthHeader();
    } catch {
      // Keep current session data if lookup fails
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(() => {
      const modalOpen = Boolean($('#auth-modal')?.open || $('#ops-modal')?.open);
      const activeEl = document.activeElement;
      const editingWorkspaceForm =
        activeEl &&
        $('#role-workspace')?.contains(activeEl) &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName);
      if (document.visibilityState === 'visible' && state.currentUser && !modalOpen && !editingWorkspaceForm) {
        syncAllData({ silent: true });
      }
    }, 15000);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // =========================================================
  // Rendering Helpers
  // =========================================================

  function renderApiStatus() {
    const dot = $('#api-status-dot');
    const label = $('#api-status-label');
    const usaStatus = $('#usa-api-status');
    if (state.apiOnline) {
      if (dot) dot.className = 'pulse-green';
      if (label) label.textContent = state.currentUser ? 'SYNC ACTIVE' : 'API ONLINE';
      if (usaStatus) {
        usaStatus.textContent = 'API Connected';
        usaStatus.className = 'val text-success';
      }
    } else {
      if (dot) dot.className = 'pulse-amber';
      if (label) label.textContent = 'API OFFLINE';
      if (usaStatus) {
        usaStatus.textContent = 'Offline';
        usaStatus.className = 'val text-danger';
      }
    }
  }

  function renderKPIs() {
    if (!state.currentUser) {
      $('#kpi-active-label').textContent = 'Active Incidents';
      $('#kpi-teams-label').textContent = 'Teams Available';
      $('#kpi-active').textContent = '--';
      $('#kpi-severe').textContent = '--';
      $('#kpi-teams').textContent = '--';
      $('#kpi-resolved').textContent = '--';
      $('#usa-severe-count').textContent = 'Sign in to view';
      $('#teams-available-badge').textContent = '--';
      return;
    }

    const list = state.overviewIncidents;
    const activeCount = list.filter((i) => i.status !== 'Resolved').length;
    const severeCount = list.filter(
      (i) => i.status !== 'Resolved' && (i.severity === 'Critical' || i.priority === 'Urgent')
    ).length;
    const resolvedCount = list.filter((i) => i.status === 'Resolved').length;

    $('#kpi-severe').textContent = String(severeCount);
    $('#kpi-resolved').textContent = String(resolvedCount);
    $('#usa-severe-count').textContent = `${severeCount} Active`;

    if (state.currentUser.role === 'Reporter') {
      const inProgressCount = list.filter((i) =>
        ['Dispatched', 'In Progress'].includes(i.status)
      ).length;
      $('#kpi-active-label').textContent = 'My Active Reports';
      $('#kpi-active').textContent = String(activeCount);
      $('#kpi-teams-label').textContent = 'In Progress';
      $('#kpi-teams').textContent = String(inProgressCount);
      $('#teams-available-badge').textContent = '--';
    } else {
      const activeTeams = state.allTeams.filter((t) => t.isActive !== false);
      const freeTeams = activeTeams.filter((t) => t.status === 'Available').length;
      $('#kpi-active-label').textContent = 'Active Incidents';
      $('#kpi-active').textContent = String(activeCount);
      $('#kpi-teams-label').textContent = 'Teams Available';
      $('#kpi-teams').textContent = `${freeTeams} / ${activeTeams.length}`;
      $('#teams-available-badge').textContent = `${freeTeams} Free`;
    }
  }

  function renderAuthHeader() {
    const heroAuthBtn = $('#hero-auth-btn');
    const navTeamsLink = $('#nav-teams-link');
    const canViewTeams =
      state.currentUser && ['Coordinator', 'Responder'].includes(state.currentUser.role);
    if (navTeamsLink) {
      navTeamsLink.classList.toggle('hidden', !canViewTeams);
    }

    if (state.currentUser) {
      $('#auth-logged-out').classList.add('hidden');
      $('#auth-logged-in').classList.remove('hidden');
      $('#user-display-name').textContent = state.currentUser.name || 'User';
      $('#user-auth-method').textContent =
        state.currentUser.authProvider === 'google' ? 'Google Sign-In' : 'Email & Password';

      const pill = $('#user-role-pill');
      pill.textContent = state.currentUser.role;
      pill.className = `role-pill role-${state.currentUser.role}`;
      $('#tab-profile-desk').classList.remove('hidden');
      if (heroAuthBtn) {
        heroAuthBtn.textContent = `Open ${state.currentUser.role} Desk`;
      }
    } else {
      $('#auth-logged-out').classList.remove('hidden');
      $('#auth-logged-in').classList.add('hidden');
      $('#tab-profile-desk').classList.add('hidden');
      const syncLabel = $('#last-sync-label');
      if (syncLabel) syncLabel.textContent = '';
      if (heroAuthBtn) {
        heroAuthBtn.textContent = 'Sign In / Register';
      }
    }
  }

  function renderIncidentList() {
    const container = $('#incident-list');
    const pagination = $('#incidents-pagination');

    if (!state.currentUser) {
      $('#incident-count-badge').textContent = '0';
      pagination.classList.add('hidden');
      container.innerHTML = `
        <div class="empty-state-box">
          <p>Sign in to view incidents scoped to your role:</p>
          <p class="muted-text">Reporter: own reports &bull; Responder: team dispatches &bull; Coordinator: all incidents.</p>
          <button type="button" class="btn btn-primary btn-xs" style="margin-top:0.6rem" data-open-auth="Reporter">Sign In</button>
        </div>
      `;
      return;
    }

    $('#incident-count-badge').textContent = String(state.incidentsMeta.total || state.incidents.length);

    if (state.incidents.length === 0) {
      container.innerHTML = `<div class="empty-state-box">No incidents found matching current filters.</div>`;
    } else {
      container.innerHTML = state.incidents
        .map((inc) => {
          const isSelected = inc._id === state.selectedIncidentId;
          const badgeVal = inc.priority || inc.severity || 'Medium';
          return `
            <button type="button" class="incident-card ${isSelected ? 'selected' : ''}" data-select-incident="${escapeHtml(inc._id)}">
              <div class="inc-card-top">
                <span class="mono-id">${escapeHtml(shortId(inc._id))}</span>
                <span class="priority-badge priority-${escapeHtml(badgeVal)}">${escapeHtml(
            inc.priority ? `PRI: ${inc.priority}` : `SEV: ${inc.severity}`
          )}</span>
              </div>
              <div class="inc-card-title">${escapeHtml(inc.title)}</div>
              <div class="inc-card-meta">
                <span>${escapeHtml(inc.location?.borough || 'Other')} &bull; ${escapeHtml(inc.category)}</span>
                <span>${escapeHtml(inc.status)}</span>
              </div>
            </button>
          `;
        })
        .join('');
    }

    if (state.incidentsMeta.totalPages > 1) {
      pagination.classList.remove('hidden');
      $('#inc-page-info').textContent = `Page ${state.incidentsMeta.page} of ${state.incidentsMeta.totalPages}`;
      $('#inc-prev-page').disabled = state.incidentsMeta.page <= 1;
      $('#inc-next-page').disabled = state.incidentsMeta.page >= state.incidentsMeta.totalPages;
    } else {
      pagination.classList.add('hidden');
    }
  }

  function renderDeliveryTracker() {
    const inc = state.selectedIncidentDetail;
    const actionsEl = $('#tracker-role-actions');
    const repSummary = $('#reporter-tracking-summary');

    if (!inc || !state.currentUser) {
      $('#track-id').textContent = '--';
      $('#track-id').removeAttribute('title');
      $('#track-severity-badge').textContent = 'SEVERITY: --';
      $('#track-severity-badge').className = 'priority-badge priority-low';
      $('#track-priority-badge').textContent = 'PRIORITY: --';
      $('#track-priority-badge').className = 'priority-badge priority-unassigned';
      $('#track-category-badge').textContent = '--';
      $('#track-title').textContent = state.currentUser ? 'No Incident Selected' : 'Sign In Required';
      $('#track-location').textContent = state.currentUser
        ? 'Select an incident from the feed or submit a new report.'
        : 'Sign in or register as a Reporter to view and track live incident activity.';
      $('#track-description').textContent = '';
      $('#track-status-value').textContent = '--';
      $('#track-time-sub').textContent = 'Awaiting selection';
      $('#stepper-fill').style.width = '0%';
      $$('#stepper-stages .stage-item').forEach((el) => el.classList.remove('done', 'active'));
      $('#track-unit-name').textContent = 'No Team Assigned';
      $('#track-unit-status').textContent = '--';
      $('#track-unit-status').className = 'unit-status-chip status-unassigned';
      $('#track-unit-meta').textContent = 'Dispatch and verification details appear here.';
      actionsEl.innerHTML = '';
      $('#track-timeline').innerHTML = `<li class="muted-text">No progress updates yet.</li>`;
      if (repSummary) repSummary.textContent = 'None selected';
      return;
    }

    const stageIdx = Math.max(0, STAGES.indexOf(inc.status));
    $('#track-id').textContent = shortId(inc._id);
    $('#track-id').title = inc._id;

    const sevBadge = $('#track-severity-badge');
    sevBadge.textContent = `SEVERITY: ${inc.severity}`;
    sevBadge.className = `priority-badge priority-${inc.severity}`;

    const priBadge = $('#track-priority-badge');
    priBadge.textContent = inc.priority ? `PRIORITY: ${inc.priority}` : 'PRIORITY: UNASSIGNED';
    priBadge.className = `priority-badge ${inc.priority ? `priority-${inc.priority}` : 'priority-unassigned'}`;

    $('#track-category-badge').textContent = inc.category;
    $('#track-title').textContent = inc.title;

    const reporterLabel = inc.reporter?.name
      ? `${inc.reporter.name}${inc.reporter.profile?.phone ? ` (${inc.reporter.profile.phone})` : ''}`
      : 'Reporter';
    const landmarkPart = inc.location?.landmark ? ` (${inc.location.landmark})` : '';
    const coordsPart =
      inc.location?.coordinates?.lat !== undefined && inc.location?.coordinates?.lng !== undefined
        ? ` • GPS: ${inc.location.coordinates.lat}, ${inc.location.coordinates.lng}`
        : '';
    $('#track-location').textContent = `${inc.location?.address || ''}${landmarkPart}, ${
      inc.location?.borough || 'Other'
    }${coordsPart} • Reported by ${reporterLabel} • ${formatTimeAgo(inc.createdAt)}`;
    $('#track-description').textContent = inc.description || '';

    $('#track-status-value').textContent = inc.status;
    $('#track-time-sub').textContent = inc.resolvedAt
      ? `Resolved ${formatDateTime(inc.resolvedAt)}`
      : `Created ${formatDateTime(inc.createdAt)}`;

    const percentMap = [8, 26, 46, 66, 84, 100];
    $('#stepper-fill').style.width = `${percentMap[stageIdx] || 8}%`;

    $$('#stepper-stages .stage-item').forEach((el, idx) => {
      el.classList.remove('done', 'active');
      if (idx < stageIdx) el.classList.add('done');
      else if (idx === stageIdx) el.classList.add('active');
    });

    const unitNameEl = $('#track-unit-name');
    const unitStatusEl = $('#track-unit-status');
    const unitMetaEl = $('#track-unit-meta');

    if (inc.assignedTeam) {
      unitNameEl.textContent = inc.assignedTeam.name;
      unitStatusEl.textContent = inc.assignedTeam.status || 'Dispatched';
      unitStatusEl.className = `unit-status-chip status-${inc.assignedTeam.status || 'Dispatched'}`;
      const verInfo = inc.verification?.isVerified
        ? `Verified by ${inc.verification.verifiedBy?.name || 'Coordinator'} (${formatDateTime(
            inc.verification.verifiedAt
          )})`
        : 'Pending verification';
      unitMetaEl.textContent = `Type: ${inc.assignedTeam.teamType} • ${verInfo}`;
    } else {
      unitNameEl.textContent = 'No Team Assigned';
      unitStatusEl.textContent = inc.verification?.isVerified ? 'Verified' : 'Unverified';
      unitStatusEl.className = 'unit-status-chip status-unassigned';
      unitMetaEl.textContent = inc.verification?.isVerified
        ? `Verified by ${inc.verification.verifiedBy?.name || 'Coordinator'}${
            inc.verification.notes ? ` — "${inc.verification.notes}"` : ''
          }`
        : 'Awaiting coordinator review and team dispatch.';
    }

    // Role-based quick actions on tracker
    const role = state.currentUser.role;
    const btns = [];
    const isOwner =
      role === 'Reporter' &&
      inc.reporter &&
      String(inc.reporter._id || inc.reporter) === String(state.currentUser._id);

    if (isOwner && inc.status === 'Reported') {
      btns.push(`<button type="button" class="btn btn-ghost btn-xs" data-edit-inc="${escapeHtml(inc._id)}">Edit Report</button>`);
      btns.push(`<button type="button" class="btn btn-danger-outline btn-xs" data-delete-inc="${escapeHtml(inc._id)}">Delete</button>`);
    }

    if (role === 'Coordinator') {
      if (inc.status === 'Reported') {
        btns.push(`<button type="button" class="btn btn-primary btn-xs" data-review-inc="${escapeHtml(inc._id)}">Review &amp; Verify</button>`);
      } else if (inc.status === 'Reviewed') {
        btns.push(`<button type="button" class="btn btn-primary btn-xs" data-prioritise-inc="${escapeHtml(inc._id)}">Prioritise</button>`);
      } else if (inc.status === 'Prioritised') {
        btns.push(`<button type="button" class="btn btn-primary btn-xs" data-dispatch-inc="${escapeHtml(inc._id)}">Dispatch Team</button>`);
      }
      if (inc.status !== 'Resolved') {
        btns.push(`<button type="button" class="btn btn-ghost btn-xs" data-edit-inc="${escapeHtml(inc._id)}">Edit</button>`);
      }
      if (inc.status === 'Reported' || inc.status === 'Reviewed') {
        btns.push(`<button type="button" class="btn btn-danger-outline btn-xs" data-delete-inc="${escapeHtml(inc._id)}">Delete</button>`);
      }
    }

    if (role === 'Responder') {
      if (inc.status === 'Dispatched') {
        btns.push(
          `<button type="button" class="btn btn-primary btn-xs" data-responder-status="${escapeHtml(inc._id)}" data-target-status="In Progress">Start (In Progress)</button>`
        );
      } else if (inc.status === 'In Progress') {
        btns.push(
          `<button type="button" class="btn btn-success btn-xs" data-responder-status="${escapeHtml(inc._id)}" data-target-status="Resolved">Mark Resolved</button>`
        );
      }
    }

    actionsEl.innerHTML = btns.join('');

    if (repSummary) {
      repSummary.textContent = `${shortId(inc._id)} ${inc.title} — ${inc.status}`;
    }

    const updates = Array.isArray(inc.progressUpdates) ? [...inc.progressUpdates].reverse() : [];
    if (updates.length === 0) {
      $('#track-timeline').innerHTML = `<li class="muted-text">No progress updates yet.</li>`;
    } else {
      $('#track-timeline').innerHTML = updates
        .map((ev) => {
          const actor = ev.updatedBy?.name ? ` (${ev.updatedBy.name})` : '';
          return `
            <li class="timeline-item">
              <span><strong>${escapeHtml(ev.status)}</strong>${escapeHtml(actor)} — ${escapeHtml(
            ev.note || 'Status updated'
          )}</span>
              <span class="timeline-time">${escapeHtml(formatDateTime(ev.updatedAt))}</span>
            </li>
          `;
        })
        .join('');
    }
  }

  function renderNYCMap() {
    const routeLayer = $('#nyc-route-layer');
    const unitsLayer = $('#nyc-units-layer');
    const incLayer = $('#nyc-incidents-layer');

    if (!state.currentUser) {
      routeLayer.innerHTML = '';
      unitsLayer.innerHTML = '';
      incLayer.innerHTML = '';
      return;
    }

    const selected = state.selectedIncidentDetail;
    const assignedTeamObj =
      selected?.assignedTeam &&
      (state.allTeams.find((t) => t._id === (selected.assignedTeam._id || selected.assignedTeam)) ||
        selected.assignedTeam);

    if (selected && assignedTeamObj && selected.status !== 'Resolved') {
      const incPt = getIncidentSvgPoint(selected);
      const teamPt = getTeamSvgPoint(assignedTeamObj);
      routeLayer.innerHTML = `
        <line x1="${teamPt.x}" y1="${teamPt.y}" x2="${incPt.x}" y2="${incPt.y}" class="map-route-line" />
      `;
    } else {
      routeLayer.innerHTML = '';
    }

    unitsLayer.innerHTML = state.allTeams
      .filter((t) => t.isActive !== false)
      .map((team) => {
        const pt = getTeamSvgPoint(team);
        const fill =
          team.status === 'Available'
            ? '#10b981'
            : team.status === 'Dispatched'
            ? '#3b82f6'
            : team.status === 'Busy'
            ? '#f59e0b'
            : '#64748b';
        return `
          <g transform="translate(${pt.x}, ${pt.y})">
            <circle r="6.5" fill="${fill}" stroke="#ffffff" stroke-width="1.5" />
            <text y="-10" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="JetBrains Mono, monospace">${escapeHtml(
              team.name
            )}</text>
            <title>${escapeHtml(team.name)} (${escapeHtml(team.teamType)}) — ${escapeHtml(team.status)}</title>
          </g>
        `;
      })
      .join('');

    incLayer.innerHTML = state.overviewIncidents
      .map((inc) => {
        const pt = getIncidentSvgPoint(inc);
        const isSelected = inc._id === state.selectedIncidentId;
        const isSevere = inc.severity === 'Critical' || inc.priority === 'Urgent';
        const color =
          inc.status === 'Resolved'
            ? '#10b981'
            : isSevere
            ? '#ef4444'
            : inc.severity === 'High' || inc.priority === 'High'
            ? '#f59e0b'
            : '#3b82f6';

        return `
          <g class="map-pin-group" data-select-incident="${escapeHtml(inc._id)}" transform="translate(${pt.x}, ${pt.y})">
            ${
              isSevere && inc.status !== 'Resolved'
                ? `<circle r="17" fill="rgba(239,68,68,0.22)" stroke="#ef4444" stroke-width="1" />`
                : ''
            }
            ${isSelected ? `<circle r="13" fill="none" stroke="#ffffff" stroke-width="2" />` : ''}
            <circle r="7" fill="${color}" stroke="#060b14" stroke-width="2" />
            <title>${escapeHtml(shortId(inc._id))}: ${escapeHtml(inc.title)} (${escapeHtml(inc.status)})</title>
          </g>
        `;
      })
      .join('');
  }

  function renderTeamsPanel() {
    const container = $('#teams-list');
    const teamsPanel = $('#teams-panel');
    const commandGrid = $('#command-grid');
    const canViewTeams =
      state.currentUser && ['Coordinator', 'Responder'].includes(state.currentUser.role);

    if (teamsPanel) teamsPanel.classList.toggle('hidden', !canViewTeams);
    if (commandGrid) commandGrid.classList.toggle('two-col-grid', !canViewTeams);

    if (!canViewTeams) {
      container.innerHTML = '';
      return;
    }

    if (state.allTeams.length === 0) {
      container.innerHTML = `<div class="empty-state-box">No response teams created yet.</div>`;
      return;
    }

    const selected = state.selectedIncidentDetail;
    const isCoord = state.currentUser.role === 'Coordinator';

    container.innerHTML = state.allTeams
      .map((team) => {
        const memberNames = (team.members || []).map((m) => m.name).filter(Boolean).join(', ');
        const canQuickDispatch =
          isCoord &&
          team.isActive !== false &&
          team.status === 'Available' &&
          selected &&
          selected.status === 'Prioritised';

        return `
          <div class="team-card">
            <div class="team-card-top">
              <span class="team-name">${escapeHtml(team.name)}</span>
              <span class="unit-status-chip status-${escapeHtml(team.status)}">${escapeHtml(team.status)}</span>
            </div>
            <div class="team-meta">${escapeHtml(team.teamType)} &bull; ${escapeHtml(
          team.baseLocation || 'Base unspecified'
        )}${team.isActive === false ? ' &bull; INACTIVE' : ''}</div>
            <div class="team-meta">Members: ${escapeHtml(memberNames || 'None assigned')}</div>
            ${
              team.contactInfo?.radioChannel || team.contactInfo?.phone
                ? `<div class="team-meta">${escapeHtml(
                    [team.contactInfo?.radioChannel, team.contactInfo?.phone].filter(Boolean).join(' • ')
                  )}</div>`
                : ''
            }
            <div class="action-stack" style="margin-top:0.25rem">
              <button type="button" class="btn btn-ghost btn-xs" data-view-team="${escapeHtml(team._id)}">Details</button>
              ${
                canQuickDispatch
                  ? `<button type="button" class="btn btn-primary btn-xs" data-quick-dispatch-inc="${escapeHtml(
                      selected._id
                    )}" data-quick-dispatch-team="${escapeHtml(team._id)}">Dispatch to ${escapeHtml(
                      shortId(selected._id)
                    )}</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderReporterDesk() {
    const form = $('#report-incident-form');
    const submitBtn = $('#submit-incident-btn');
    const ownList = $('#reporter-own-actions');

    const isReporter = state.currentUser?.role === 'Reporter';
    Array.from(form.elements).forEach((el) => {
      el.disabled = !isReporter;
    });
    submitBtn.textContent = isReporter
      ? 'Submit Emergency Incident'
      : 'Sign In as Reporter to Submit';

    if (!isReporter) {
      ownList.innerHTML = '';
      return;
    }

    if (state.overviewIncidents.length === 0) {
      ownList.innerHTML = `<div class="empty-state-box">You have not submitted any incidents yet.</div>`;
      return;
    }

    ownList.innerHTML = state.overviewIncidents
      .map((inc) => {
        const canEditOrDelete = inc.status === 'Reported';
        return `
          <div class="team-card">
            <div class="team-card-top">
              <strong>${escapeHtml(shortId(inc._id))} &bull; ${escapeHtml(inc.title)}</strong>
              <span class="pill-info">${escapeHtml(inc.status)}</span>
            </div>
            <div class="team-meta">${escapeHtml(inc.category)} &bull; ${escapeHtml(
          inc.location?.borough || ''
        )} &bull; Severity: ${escapeHtml(inc.severity)}</div>
            <div class="action-stack">
              <button type="button" class="btn btn-ghost btn-xs" data-select-incident="${escapeHtml(inc._id)}">Track</button>
              ${
                canEditOrDelete
                  ? `<button type="button" class="btn btn-ghost btn-xs" data-edit-inc="${escapeHtml(
                      inc._id
                    )}">Edit</button>
                     <button type="button" class="btn btn-danger-outline btn-xs" data-delete-inc="${escapeHtml(
                       inc._id
                     )}">Delete</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderCoordinatorDesk() {
    if (state.currentUser?.role !== 'Coordinator') return;

    // Sub-tab active state
    $$('[data-coord-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coordTab === state.coordSubTab);
    });
    $$('.coord-subpanel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `coord-panel-${state.coordSubTab}`);
    });

    // 1. Incidents Triage Table
    const tbody = $('#coordinator-table-body');
    if (state.incidents.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted-text">No incidents available.</td></tr>`;
    } else {
      tbody.innerHTML = state.incidents
        .map((inc) => {
          const teamName = inc.assignedTeam?.name || 'Unassigned';
          const btns = [`<button type="button" class="btn btn-ghost btn-xs" data-select-incident="${escapeHtml(inc._id)}">Track</button>`];

          if (inc.status === 'Reported') {
            btns.push(`<button type="button" class="btn btn-primary btn-xs" data-review-inc="${escapeHtml(inc._id)}">Review</button>`);
          } else if (inc.status === 'Reviewed') {
            btns.push(`<button type="button" class="btn btn-primary btn-xs" data-prioritise-inc="${escapeHtml(inc._id)}">Prioritise</button>`);
          } else if (inc.status === 'Prioritised') {
            btns.push(`<button type="button" class="btn btn-primary btn-xs" data-dispatch-inc="${escapeHtml(inc._id)}">Dispatch</button>`);
          }

          if (inc.status !== 'Resolved') {
            btns.push(`<button type="button" class="btn btn-ghost btn-xs" data-edit-inc="${escapeHtml(inc._id)}">Edit</button>`);
          }
          if (inc.status === 'Reported' || inc.status === 'Reviewed') {
            btns.push(`<button type="button" class="btn btn-danger-outline btn-xs" data-delete-inc="${escapeHtml(inc._id)}">Delete</button>`);
          }

          return `
            <tr>
              <td>
                <span class="mono-id">${escapeHtml(shortId(inc._id))}</span><br />
                <strong>${escapeHtml(inc.title)}</strong><br />
                <span class="muted-text">${escapeHtml(inc.location?.borough || '')} &bull; ${escapeHtml(inc.category)}</span>
              </td>
              <td>
                <span class="priority-badge priority-${escapeHtml(inc.severity)}">${escapeHtml(inc.severity)}</span>
                ${
                  inc.priority
                    ? `<span class="priority-badge priority-${escapeHtml(inc.priority)}">${escapeHtml(inc.priority)}</span>`
                    : `<span class="priority-badge priority-unassigned">No Priority</span>`
                }
              </td>
              <td><span class="pill-info">${escapeHtml(inc.status)}</span></td>
              <td>${escapeHtml(teamName)}</td>
              <td><div class="action-stack">${btns.join('')}</div></td>
            </tr>
          `;
        })
        .join('');
    }

    const coordIncPag = $('#coord-incidents-pagination');
    if (coordIncPag) {
      if (state.incidentsMeta.totalPages > 1) {
        coordIncPag.classList.remove('hidden');
        $('#coord-inc-page-info').textContent = `Page ${state.incidentsMeta.page} of ${state.incidentsMeta.totalPages}`;
        $('#coord-inc-prev').disabled = state.incidentsMeta.page <= 1;
        $('#coord-inc-next').disabled = state.incidentsMeta.page >= state.incidentsMeta.totalPages;
      } else {
        coordIncPag.classList.add('hidden');
      }
    }

    // 2. Teams Management
    const membersBox = $('#create-team-members-box');
    const prevCheckedMembers = new Set(
      Array.from(membersBox.querySelectorAll('input[name="create-team-member"]:checked')).map((cb) => cb.value)
    );
    if (state.respondersList.length === 0) {
      membersBox.innerHTML = `<span class="muted-text">No active Responder users provisioned yet.</span>`;
    } else {
      membersBox.innerHTML = state.respondersList
        .map(
          (u) => `
          <label class="checkbox-item">
            <input type="checkbox" name="create-team-member" value="${escapeHtml(u._id)}" ${
            prevCheckedMembers.has(String(u._id)) ? 'checked' : ''
          } />
            <span>${escapeHtml(u.name)} ${u.profile?.badgeNumber ? `(${escapeHtml(u.profile.badgeNumber)})` : ''}</span>
          </label>
        `
        )
        .join('');
    }

    const teamsTbody = $('#coord-teams-table-body');
    if (state.teams.length === 0) {
      teamsTbody.innerHTML = `<tr><td colspan="5" class="muted-text">No teams match current filters.</td></tr>`;
    } else {
      teamsTbody.innerHTML = state.teams
        .map((team) => {
          const statusOpts = TEAM_STATUSES.map(
            (st) => `<option value="${st}" ${team.status === st ? 'selected' : ''}>${st}</option>`
          ).join('');
          return `
            <tr>
              <td>
                <strong>${escapeHtml(team.name)}</strong><br />
                <span class="muted-text">${escapeHtml(team.teamType)} &bull; ${escapeHtml(team.baseLocation || 'No base')} ${
            team.isActive === false ? '• Inactive' : ''
          }</span>
              </td>
              <td>
                <select class="inline-select" data-team-status-select="${escapeHtml(team._id)}">${statusOpts}</select>
              </td>
              <td>${(team.members || []).length}</td>
              <td>${(team.assignedIncidents || []).length}</td>
              <td>
                <div class="action-stack">
                  <button type="button" class="btn btn-ghost btn-xs" data-view-team="${escapeHtml(team._id)}">View</button>
                  <button type="button" class="btn btn-ghost btn-xs" data-edit-team="${escapeHtml(team._id)}">Edit</button>
                  <button type="button" class="btn btn-danger-outline btn-xs" data-delete-team="${escapeHtml(team._id)}">Delete</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    const teamsPag = $('#teams-pagination');
    if (state.teamsMeta.totalPages > 1) {
      teamsPag.classList.remove('hidden');
      $('#teams-page-info').textContent = `Page ${state.teamsMeta.page} of ${state.teamsMeta.totalPages}`;
      $('#teams-prev-page').disabled = state.teamsMeta.page <= 1;
      $('#teams-next-page').disabled = state.teamsMeta.page >= state.teamsMeta.totalPages;
    } else {
      teamsPag.classList.add('hidden');
    }

    // 3. Assignments Management
    const prioritisedIncs = state.overviewIncidents.filter((i) => i.status === 'Prioritised');
    const availableTeams = state.allTeams.filter((t) => t.isActive !== false && t.status === 'Available');

    const assignIncSelect = $('#assign-incident-select');
    const prevAssignInc = assignIncSelect.value;
    assignIncSelect.innerHTML = prioritisedIncs.length
      ? prioritisedIncs
          .map(
            (i) =>
              `<option value="${escapeHtml(i._id)}" ${
                prevAssignInc === String(i._id) ? 'selected' : ''
              }>${escapeHtml(shortId(i._id))} — ${escapeHtml(i.title)} (${escapeHtml(
                i.priority || i.severity
              )})</option>`
          )
          .join('')
      : `<option value="">No Prioritised incidents ready for dispatch</option>`;

    const assignTeamSelect = $('#assign-team-select');
    const prevAssignTeam = assignTeamSelect.value;
    assignTeamSelect.innerHTML = availableTeams.length
      ? availableTeams
          .map(
            (t) =>
              `<option value="${escapeHtml(t._id)}" ${
                prevAssignTeam === String(t._id) ? 'selected' : ''
              }>${escapeHtml(t.name)} (${escapeHtml(t.teamType)})</option>`
          )
          .join('')
      : `<option value="">No Available active teams</option>`;

    const assignTeamFilter = $('#coord-assign-filter-team');
    const prevTeamFilter = state.assignmentFilters.team;
    assignTeamFilter.innerHTML = [
      `<option value="">All Teams</option>`,
      ...state.allTeams.map(
        (t) => `<option value="${escapeHtml(t._id)}" ${prevTeamFilter === t._id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
      ),
    ].join('');

    const assignTbody = $('#coord-assignments-table-body');
    if (state.assignments.length === 0) {
      assignTbody.innerHTML = `<tr><td colspan="5" class="muted-text">No assignments found.</td></tr>`;
    } else {
      assignTbody.innerHTML = state.assignments
        .map((a) => {
          return `
            <tr>
              <td>
                <strong>${escapeHtml(a.incident?.title || shortId(a.incident))}</strong><br />
                <span class="muted-text">${escapeHtml(a.incident?.location?.borough || '')}</span>
              </td>
              <td>${escapeHtml(a.team?.name || '--')}</td>
              <td><span class="unit-status-chip status-${escapeHtml(a.status)}">${escapeHtml(a.status)}</span></td>
              <td class="muted-text">${escapeHtml(formatDateTime(a.assignedAt))}</td>
              <td>
                <div class="action-stack">
                  <button type="button" class="btn btn-ghost btn-xs" data-view-assignment="${escapeHtml(a._id)}">View</button>
                  ${
                    a.status === 'Assigned'
                      ? `<button type="button" class="btn btn-warning btn-xs" data-cancel-assignment="${escapeHtml(
                          a._id
                        )}">Cancel</button>`
                      : ''
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    const coordAssignPag = $('#coord-assign-pagination');
    if (state.assignmentsMeta.totalPages > 1) {
      coordAssignPag.classList.remove('hidden');
      $('#coord-assign-page-info').textContent = `Page ${state.assignmentsMeta.page} of ${state.assignmentsMeta.totalPages}`;
      $('#coord-assign-prev').disabled = state.assignmentsMeta.page <= 1;
      $('#coord-assign-next').disabled = state.assignmentsMeta.page >= state.assignmentsMeta.totalPages;
    } else {
      coordAssignPag.classList.add('hidden');
    }

    // 4. Users Management
    const newUserTeamSel = $('#new-user-team');
    const prevSelectedTeam = newUserTeamSel.value;
    newUserTeamSel.innerHTML = [
      `<option value="">Unassigned</option>`,
      ...state.allTeams
        .filter((t) => t.isActive !== false)
        .map(
          (t) =>
            `<option value="${escapeHtml(t._id)}" ${prevSelectedTeam === t._id ? 'selected' : ''}>${escapeHtml(
              t.name
            )} (${escapeHtml(t.teamType)})</option>`
        ),
    ].join('');
    newUserTeamSel.disabled = $('#new-user-role').value !== 'Responder';

    const usersTbody = $('#coord-users-table-body');
    if (state.users.length === 0) {
      usersTbody.innerHTML = `<tr><td colspan="5" class="muted-text">No users match filters.</td></tr>`;
    } else {
      usersTbody.innerHTML = state.users
        .map((u) => {
          return `
            <tr>
              <td>
                <strong>${escapeHtml(u.name)}</strong><br />
                <span class="muted-text">${escapeHtml(u.email)}</span>
              </td>
              <td>
                <span class="role-pill role-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span>
                <span class="muted-text">${escapeHtml(u.authProvider)}</span>
              </td>
              <td>${escapeHtml(u.team?.name || '--')}</td>
              <td>${u.isActive ? '<span class="text-success">Active</span>' : '<span class="text-danger">Inactive</span>'}</td>
              <td>
                <div class="action-stack">
                  <button type="button" class="btn btn-ghost btn-xs" data-view-user="${escapeHtml(u._id)}">View / Edit</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    const usersPag = $('#coord-users-pagination');
    if (state.usersMeta.totalPages > 1) {
      usersPag.classList.remove('hidden');
      $('#coord-users-page-info').textContent = `Page ${state.usersMeta.page} of ${state.usersMeta.totalPages}`;
      $('#coord-users-prev').disabled = state.usersMeta.page <= 1;
      $('#coord-users-next').disabled = state.usersMeta.page >= state.usersMeta.totalPages;
    } else {
      usersPag.classList.add('hidden');
    }
  }

  function renderResponderDesk() {
    if (state.currentUser?.role !== 'Responder') return;

    $$('[data-resp-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.respTab === state.respSubTab);
    });
    $$('.resp-subpanel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `resp-panel-${state.respSubTab}`);
    });

    // 1. Assigned Incidents
    const grid = $('#responder-cards-grid');
    if (state.overviewIncidents.length === 0) {
      grid.innerHTML = `<div class="empty-state-box">No incidents are currently assigned to your team.</div>`;
    } else {
      grid.innerHTML = state.overviewIncidents
        .map((inc) => {
          return `
            <div class="responder-task-card">
              <div class="inc-card-top">
                <span class="mono-id">${escapeHtml(shortId(inc._id))}</span>
                <span class="priority-badge priority-${escapeHtml(inc.priority || inc.severity)}">${escapeHtml(
            inc.priority || inc.severity
          )}</span>
              </div>
              <h4>${escapeHtml(inc.title)}</h4>
              <p class="muted-text">${escapeHtml(inc.location?.address || '')}, ${escapeHtml(
            inc.location?.borough || ''
          )}</p>
              <p class="muted-text">Stage: <strong>${escapeHtml(inc.status)}</strong> &bull; Team: <strong>${escapeHtml(
            inc.assignedTeam?.name || 'Your Team'
          )}</strong></p>
              <div class="unit-quick-actions">
                ${
                  inc.status === 'Dispatched'
                    ? `<button type="button" class="btn btn-primary btn-xs" data-responder-status="${escapeHtml(
                        inc._id
                      )}" data-target-status="In Progress">Start (In Progress)</button>`
                    : ''
                }
                ${
                  inc.status === 'In Progress'
                    ? `<button type="button" class="btn btn-success btn-xs" data-responder-status="${escapeHtml(
                        inc._id
                      )}" data-target-status="Resolved">Mark Resolved</button>`
                    : ''
                }
                <button type="button" class="btn btn-ghost btn-xs" data-select-incident="${escapeHtml(inc._id)}">Inspect Tracker</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // 2. Responder Assignments
    const assignTbody = $('#resp-assignments-table-body');
    if (state.assignments.length === 0) {
      assignTbody.innerHTML = `<tr><td colspan="5" class="muted-text">No assignments found for your team.</td></tr>`;
    } else {
      assignTbody.innerHTML = state.assignments
        .map((a) => {
          return `
            <tr>
              <td>
                <strong>${escapeHtml(a.incident?.title || shortId(a.incident))}</strong><br />
                <span class="muted-text">${escapeHtml(a.incident?.status || '')}</span>
              </td>
              <td>${escapeHtml(a.team?.name || '--')}</td>
              <td><span class="unit-status-chip status-${escapeHtml(a.status)}">${escapeHtml(a.status)}</span></td>
              <td class="muted-text">${escapeHtml(a.notes || '--')}</td>
              <td>
                <div class="action-stack">
                  <button type="button" class="btn btn-ghost btn-xs" data-view-assignment="${escapeHtml(a._id)}">View</button>
                  ${
                    a.status === 'Assigned'
                      ? `<button type="button" class="btn btn-primary btn-xs" data-resp-assignment-status="${escapeHtml(
                          a._id
                        )}" data-target-status="Active">Activate</button>`
                      : ''
                  }
                  ${
                    a.status === 'Active'
                      ? `<button type="button" class="btn btn-success btn-xs" data-resp-assignment-status="${escapeHtml(
                          a._id
                        )}" data-target-status="Completed">Complete</button>`
                      : ''
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    const respAssignPag = $('#resp-assign-pagination');
    if (state.assignmentsMeta.totalPages > 1) {
      respAssignPag.classList.remove('hidden');
      $('#resp-assign-page-info').textContent = `Page ${state.assignmentsMeta.page} of ${state.assignmentsMeta.totalPages}`;
      $('#resp-assign-prev').disabled = state.assignmentsMeta.page <= 1;
      $('#resp-assign-next').disabled = state.assignmentsMeta.page >= state.assignmentsMeta.totalPages;
    } else {
      respAssignPag.classList.add('hidden');
    }

    // 3. Responder Team(s)
    const teamGrid = $('#resp-teams-grid');
    if (state.allTeams.length === 0) {
      teamGrid.innerHTML = `<div class="empty-state-box">You are not currently assigned to any response team.</div>`;
    } else {
      teamGrid.innerHTML = state.allTeams
        .map((team) => {
          const statusOpts = TEAM_STATUSES.map(
            (st) => `<option value="${st}" ${team.status === st ? 'selected' : ''}>${st}</option>`
          ).join('');
          return `
            <div class="responder-task-card">
              <div class="inc-card-top">
                <strong>${escapeHtml(team.name)}</strong>
                <span class="unit-status-chip status-${escapeHtml(team.status)}">${escapeHtml(team.status)}</span>
              </div>
              <p class="muted-text">${escapeHtml(team.teamType)} &bull; ${escapeHtml(
            team.baseLocation || 'No base specified'
          )}</p>
              <p class="muted-text">Radio: ${escapeHtml(team.contactInfo?.radioChannel || '--')} &bull; Phone: ${escapeHtml(
            team.contactInfo?.phone || '--'
          )}</p>
              <p class="muted-text">Active Incidents: ${(team.assignedIncidents || []).length}</p>
              <div class="form-group" style="margin-bottom:0.35rem">
                <label>Update Team Status</label>
                <select class="inline-select" data-team-status-select="${escapeHtml(team._id)}">${statusOpts}</select>
              </div>
              <button type="button" class="btn btn-ghost btn-xs" data-view-team="${escapeHtml(team._id)}">Inspect Team Roster</button>
            </div>
          `;
        })
        .join('');
    }
  }

  function renderProfileDesk(force = false) {
    const user = state.currentUser;
    if (!user) return;

    const form = $('#self-profile-form');
    const isEditing = form && form.contains(document.activeElement);
    if (force || (!state.profileDirty && !isEditing)) {
      $('#self-name').value = user.name || '';
      $('#self-email').value = user.email || '';
      $('#self-role').value = user.role || '';
      $('#self-provider').value = user.authProvider === 'google' ? 'Google Sign-In' : 'Email & Password';
      $('#self-phone').value = user.profile?.phone || '';
      $('#self-badge').value = user.profile?.badgeNumber || '';
      $('#self-department').value = user.profile?.department || '';
      $('#self-avatar').value = user.profile?.avatar || '';
      $('#self-address').value = user.profile?.address || '';
    }

    const isLocal = user.authProvider === 'local';
    $('#password-google-note').classList.toggle('hidden', isLocal);
    $('#change-password-form').classList.toggle('hidden', !isLocal);
  }

  function renderWorkspaceTabs() {
    const currentRole = state.currentUser?.role || null;
    if (
      currentRole &&
      state.workspaceRole !== 'Profile' &&
      state.workspaceRole !== currentRole
    ) {
      state.workspaceRole = currentRole;
    }

    $$('.role-tab').forEach((btn) => {
      const tabRole = btn.dataset.workspaceRole;
      if (currentRole) {
        const visible = tabRole === currentRole || tabRole === 'Profile';
        btn.classList.toggle('hidden', !visible);
      } else {
        btn.classList.toggle('hidden', tabRole === 'Profile');
      }
      btn.classList.toggle('active', tabRole === state.workspaceRole);
    });
    $$('.desk-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `desk-${state.workspaceRole}`);
    });

    const noticeText = $('#workspace-notice-text');
    const noticeCta = $('#workspace-signin-cta');

    if (state.currentUser) {
      const role = state.currentUser.role;
      const isAuthorizedDesk =
        state.workspaceRole === 'Profile' || state.workspaceRole === role;

      if (isAuthorizedDesk) {
        noticeText.innerHTML = `Signed in as <strong>${escapeHtml(
          state.currentUser.name
        )}</strong> (${escapeHtml(role)}).`;
        noticeCta.classList.add('hidden');
      } else {
        noticeText.innerHTML = `Signed in as <strong>${escapeHtml(
          role
        )}</strong>. Actions inside <strong>${escapeHtml(
          state.workspaceRole
        )} Desk</strong> require a ${escapeHtml(state.workspaceRole)} account.`;
        noticeCta.dataset.openAuth = state.workspaceRole;
        noticeCta.textContent = `Switch to ${state.workspaceRole}`;
        noticeCta.classList.remove('hidden');
      }
    } else {
      noticeText.innerHTML = `Viewing <strong>${escapeHtml(
        state.workspaceRole
      )} Desk</strong>. Sign in or register to submit and manage incidents.`;
      noticeCta.dataset.openAuth = state.workspaceRole === 'Profile' ? 'Reporter' : state.workspaceRole;
      noticeCta.textContent = 'Sign In Now';
      noticeCta.classList.remove('hidden');
    }

    if (currentRole !== 'Coordinator') {
      const coordBody = $('#coordinator-table-body');
      if (coordBody) {
        coordBody.innerHTML = `<tr><td colspan="5" class="muted-text">Sign in as a Coordinator to triage and manage incidents.</td></tr>`;
      }
      const teamsBody = $('#coord-teams-table-body');
      if (teamsBody) teamsBody.innerHTML = '';
      const assignBody = $('#coord-assignments-table-body');
      if (assignBody) assignBody.innerHTML = '';
      const usersBody = $('#coord-users-table-body');
      if (usersBody) usersBody.innerHTML = '';
      const membersBox = $('#create-team-members-box');
      if (membersBox) membersBox.innerHTML = '';
      const assignIncSel = $('#assign-incident-select');
      if (assignIncSel) assignIncSel.innerHTML = '';
      const assignTeamSel = $('#assign-team-select');
      if (assignTeamSel) assignTeamSel.innerHTML = '';
      const newUserTeamSel = $('#new-user-team');
      if (newUserTeamSel) newUserTeamSel.innerHTML = '<option value="">Unassigned</option>';
    }
    if (currentRole !== 'Responder') {
      const respGrid = $('#responder-cards-grid');
      if (respGrid) {
        respGrid.innerHTML = `<div class="empty-state-box">Sign in as a Responder to view team dispatches and update field status.</div>`;
      }
      const respAssignBody = $('#resp-assignments-table-body');
      if (respAssignBody) respAssignBody.innerHTML = '';
      const respTeamsGrid = $('#resp-teams-grid');
      if (respTeamsGrid) respTeamsGrid.innerHTML = '';
    }
  }

  function renderAnalytics() {
    const list = state.overviewIncidents;
    if (!state.currentUser || list.length === 0) {
      const msg = state.currentUser ? 'No incident records available yet.' : 'Sign in to view live incident analytics.';
      $('#priority-bars').innerHTML = `<p class="muted-text">${msg}</p>`;
      $('#borough-bars').innerHTML = `<p class="muted-text">${msg}</p>`;
      const catBars = $('#category-bars');
      if (catBars) catBars.innerHTML = `<p class="muted-text">${msg}</p>`;
      return;
    }

    const total = list.length;
    const priMeta = [
      { key: 'Urgent', label: 'Priority: Urgent', color: '#ef4444' },
      { key: 'High', label: 'Priority: High', color: '#f59e0b' },
      { key: 'Medium', label: 'Priority: Medium', color: '#3b82f6' },
      { key: 'Low', label: 'Priority: Low', color: '#94a3b8' },
      { key: null, label: 'Priority: Unassigned', color: '#475569' },
    ];
    const sevMeta = [
      { key: 'Critical', label: 'Severity: Critical', color: '#dc2626' },
      { key: 'High', label: 'Severity: High', color: '#d97706' },
      { key: 'Medium', label: 'Severity: Medium', color: '#2563eb' },
      { key: 'Low', label: 'Severity: Low', color: '#64748b' },
    ];

    const renderBars = (items, getter) =>
      items
        .map((m) => {
          const count = list.filter((i) => getter(i) === m.key).length;
          const pct = Math.round((count / total) * 100);
          return `
            <div>
              <div class="bar-row-top">
                <span>${m.label}</span>
                <strong>${count} (${pct}%)</strong>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${pct}%; background:${m.color};"></div>
              </div>
            </div>
          `;
        })
        .join('');

    $('#priority-bars').innerHTML =
      renderBars(priMeta, (i) => i.priority ?? null) +
      `<hr style="border:none;border-top:1px solid rgba(148,163,184,0.15);margin:0.4rem 0" />` +
      renderBars(sevMeta, (i) => i.severity);

    $('#borough-bars').innerHTML = BOROUGHS.map((b) => {
      const count = list.filter((i) => (i.location?.borough || 'Other') === b).length;
      const pct = Math.round((count / total) * 100);
      return `
        <div>
          <div class="bar-row-top">
            <span>${b}</span>
            <strong>${count} (${pct}%)</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%; background:#06b6d4;"></div>
          </div>
        </div>
      `;
    }).join('');

    const catBars = $('#category-bars');
    if (catBars) {
      catBars.innerHTML = CATEGORIES.map((cat) => {
        const count = list.filter((i) => i.category === cat).length;
        const pct = Math.round((count / total) * 100);
        return `
          <div>
            <div class="bar-row-top">
              <span>${escapeHtml(cat)}</span>
              <strong>${count} (${pct}%)</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${pct}%; background:#3b82f6;"></div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  function renderAll() {
    renderApiStatus();
    renderAuthHeader();
    renderKPIs();
    renderIncidentList();
    renderDeliveryTracker();
    renderNYCMap();
    renderTeamsPanel();
    renderReporterDesk();
    renderCoordinatorDesk();
    renderResponderDesk();
    renderProfileDesk();
    renderWorkspaceTabs();
    renderAnalytics();
  }

  // =========================================================
  // Auth Modal Controller (Native <dialog>)
  // =========================================================

  function updateAuthModalView() {
    $$('.role-select-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.authRole === state.modalRole);
    });

    const isReporter = state.modalRole === 'Reporter';
    $('#auth-reporter-panel').classList.toggle('hidden', !isReporter);
    $('#auth-privileged-panel').classList.toggle('hidden', isReporter);

    if (isReporter) {
      const isReg = state.reporterAuthMode === 'register';
      $$('[data-reporter-mode]').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.reporterMode === state.reporterAuthMode);
      });
      $('#reporter-login-form').classList.toggle('hidden', isReg);
      $('#reporter-register-form').classList.toggle('hidden', !isReg);
      $('#auth-modal-title').textContent = isReg
        ? 'Create Citizen Reporter Account'
        : 'Sign In to Operation: Save New York';

      const googleWrap = $('#google-oauth-wrap');
      if (googleWrap) {
        googleWrap.classList.toggle('hidden', !state.googleOAuthConfigured);
      }
    } else {
      $('#auth-modal-title').textContent = `${state.modalRole} Sign In`;
      $('#local-submit-btn').textContent = `Sign In as ${state.modalRole}`;
    }
  }

  function openAuthModal(role = 'Reporter', reporterMode = 'login') {
    state.modalRole = ['Reporter', 'Coordinator', 'Responder'].includes(role) ? role : 'Reporter';
    state.reporterAuthMode = reporterMode === 'register' ? 'register' : 'login';
    showFormError('#auth-modal-error', null);
    updateAuthModalView();
    const dialog = $('#auth-modal');
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  function closeAuthModal() {
    const dialog = $('#auth-modal');
    if (dialog && dialog.open) {
      dialog.close();
    }
  }

  // =========================================================
  // Generic Operational Modal Helpers (Native <dialog>)
  // =========================================================

  function openOpsModal({ tag, title, bodyHtml }) {
    $('#ops-modal-tag').textContent = tag;
    $('#ops-modal-title').textContent = title;
    showFormError('#ops-modal-error', null);
    $('#ops-modal-body').innerHTML = bodyHtml;
    const dialog = $('#ops-modal');
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  function closeOpsModal() {
    const dialog = $('#ops-modal');
    if (dialog && dialog.open) {
      dialog.close();
    }
    $('#ops-modal-body').innerHTML = '';
    showFormError('#ops-modal-error', null);
  }

  function openConfirmModal({ tag = 'CONFIRM ACTION', title, message, confirmLabel = 'Confirm', danger = true, onConfirm }) {
    openOpsModal({
      tag,
      title,
      bodyHtml: `
        <p class="muted-text" style="margin-bottom:1.1rem">${escapeHtml(message)}</p>
        <div class="action-stack" style="justify-content:flex-end">
          <button type="button" class="btn btn-ghost btn-sm" id="ops-confirm-cancel">Cancel</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm" id="ops-confirm-ok">${escapeHtml(
        confirmLabel
      )}</button>
        </div>
      `,
    });

    $('#ops-confirm-cancel').addEventListener('click', closeOpsModal);
    $('#ops-confirm-ok').addEventListener('click', async () => {
      const btn = $('#ops-confirm-ok');
      btn.disabled = true;
      try {
        await onConfirm();
        closeOpsModal();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  // =========================================================
  // Action Modals (Incident / Team / Assignment / User)
  // =========================================================

  function openEditIncidentModal(incidentId) {
    const inc =
      (state.selectedIncidentDetail?._id === incidentId && state.selectedIncidentDetail) ||
      state.incidents.find((i) => i._id === incidentId) ||
      state.overviewIncidents.find((i) => i._id === incidentId);
    if (!inc) return;

    const isCoord = state.currentUser?.role === 'Coordinator';
    const catOpts = CATEGORIES.map((c) => `<option value="${c}" ${inc.category === c ? 'selected' : ''}>${c}</option>`).join('');
    const sevOpts = SEVERITIES.map((s) => `<option value="${s}" ${inc.severity === s ? 'selected' : ''}>${s}</option>`).join('');
    const borOpts = BOROUGHS.map(
      (b) => `<option value="${b}" ${inc.location?.borough === b ? 'selected' : ''}>${b}</option>`
    ).join('');

    openOpsModal({
      tag: 'EDIT INCIDENT',
      title: `Edit Incident ${shortId(inc._id)}`,
      bodyHtml: `
        <form id="modal-edit-incident-form" class="auth-form">
          <div class="form-group">
            <label for="edit-inc-title">Title</label>
            <input id="edit-inc-title" type="text" required minlength="5" maxlength="150" value="${escapeHtml(inc.title)}" />
          </div>
          <div class="form-row two-col">
            <div class="form-group">
              <label for="edit-inc-category">Category</label>
              <select id="edit-inc-category" required>${catOpts}</select>
            </div>
            <div class="form-group">
              <label for="edit-inc-severity">Severity</label>
              <select id="edit-inc-severity" required>${sevOpts}</select>
            </div>
          </div>
          <div class="form-row two-col">
            <div class="form-group">
              <label for="edit-inc-address">Address</label>
              <input id="edit-inc-address" type="text" required minlength="3" maxlength="300" value="${escapeHtml(
                inc.location?.address || ''
              )}" />
            </div>
            <div class="form-group">
              <label for="edit-inc-borough">Borough</label>
              <select id="edit-inc-borough" required>${borOpts}</select>
            </div>
          </div>
          <div class="form-row three-col">
            <div class="form-group">
              <label for="edit-inc-landmark">Landmark</label>
              <input id="edit-inc-landmark" type="text" maxlength="150" value="${escapeHtml(
                inc.location?.landmark || ''
              )}" />
            </div>
            <div class="form-group">
              <label for="edit-inc-lat">Latitude</label>
              <input id="edit-inc-lat" type="number" step="any" min="-90" max="90" value="${
                inc.location?.coordinates?.lat ?? ''
              }" />
            </div>
            <div class="form-group">
              <label for="edit-inc-lng">Longitude</label>
              <input id="edit-inc-lng" type="number" step="any" min="-180" max="180" value="${
                inc.location?.coordinates?.lng ?? ''
              }" />
            </div>
          </div>
          <div class="form-group">
            <label for="edit-inc-description">Description</label>
            <textarea id="edit-inc-description" rows="3" required minlength="10" maxlength="2000">${escapeHtml(
              inc.description || ''
            )}</textarea>
          </div>
          ${
            isCoord
              ? `<div class="form-group">
                  <label for="edit-inc-ver-notes">Verification Notes (Coordinator)</label>
                  <textarea id="edit-inc-ver-notes" rows="2" maxlength="1000">${escapeHtml(
                    inc.verification?.notes || ''
                  )}</textarea>
                </div>`
              : ''
          }
          <button type="submit" class="btn btn-primary btn-full">Save Incident Changes</button>
        </form>
      `,
    });

    $('#modal-edit-incident-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      showFormError('#ops-modal-error', null);
      try {
        const location = {
          address: $('#edit-inc-address').value.trim(),
          borough: $('#edit-inc-borough').value,
          landmark: $('#edit-inc-landmark').value.trim(),
        };
        const rawLat = $('#edit-inc-lat').value.trim();
        const rawLng = $('#edit-inc-lng').value.trim();
        if (rawLat !== '' || rawLng !== '') {
          const coords = {};
          if (rawLat !== '') coords.lat = Number(rawLat);
          if (rawLng !== '') coords.lng = Number(rawLng);
          location.coordinates = coords;
        } else if (
          inc.location?.coordinates?.lat !== undefined ||
          inc.location?.coordinates?.lng !== undefined
        ) {
          location.coordinates = null;
        }
        const body = {
          title: $('#edit-inc-title').value.trim(),
          category: $('#edit-inc-category').value,
          severity: $('#edit-inc-severity').value,
          description: $('#edit-inc-description').value.trim(),
          location,
        };
        if (isCoord) {
          body.verificationNotes = $('#edit-inc-ver-notes').value.trim();
        }
        await apiRequest(`/api/incidents/${inc._id}`, { method: 'PATCH', body });
        closeOpsModal();
        pushToast({ title: 'Incident Updated', body: `${shortId(inc._id)} updated successfully.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  function openReviewModal(incidentId) {
    openOpsModal({
      tag: 'COORDINATOR REVIEW',
      title: `Review & Verify ${shortId(incidentId)}`,
      bodyHtml: `
        <form id="modal-review-form" class="auth-form">
          <p class="muted-text" style="margin-bottom:0.85rem">Transitions incident from <strong>Reported</strong> &rarr; <strong>Reviewed</strong> and marks verification complete.</p>
          <div class="form-group">
            <label for="review-notes">Verification Notes (optional)</label>
            <textarea id="review-notes" rows="3" maxlength="1000" placeholder="e.g., Verified via 911 audio or camera feed"></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-full">Confirm Review &amp; Verification</button>
        </form>
      `,
    });

    $('#modal-review-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest(`/api/incidents/${incidentId}/review`, {
          method: 'PATCH',
          body: { notes: $('#review-notes').value.trim() },
        });
        closeOpsModal();
        pushToast({ title: 'Incident Reviewed', body: `${shortId(incidentId)} verified and moved to Reviewed.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  function openPrioritiseModal(incidentId) {
    const inc =
      state.overviewIncidents.find((i) => i._id === incidentId) ||
      state.incidents.find((i) => i._id === incidentId);
    const priOpts = PRIORITIES.map((p) => `<option value="${p}" ${p === 'High' ? 'selected' : ''}>${p}</option>`).join('');
    const sevOpts = SEVERITIES.map(
      (s) => `<option value="${s}" ${inc?.severity === s ? 'selected' : ''}>${s}</option>`
    ).join('');

    openOpsModal({
      tag: 'COORDINATOR PRIORITISATION',
      title: `Prioritise ${shortId(incidentId)}`,
      bodyHtml: `
        <form id="modal-prioritise-form" class="auth-form">
          <p class="muted-text" style="margin-bottom:0.85rem">Transitions incident from <strong>Reviewed</strong> &rarr; <strong>Prioritised</strong>.</p>
          <div class="form-row two-col">
            <div class="form-group">
              <label for="prio-priority">Priority</label>
              <select id="prio-priority" required>${priOpts}</select>
            </div>
            <div class="form-group">
              <label for="prio-severity">Severity Override</label>
              <select id="prio-severity">${sevOpts}</select>
            </div>
          </div>
          <div class="form-group">
            <label for="prio-note">Note (optional)</label>
            <textarea id="prio-note" rows="2" maxlength="1000" placeholder="Reason for priority level..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-full">Set Priority</button>
        </form>
      `,
    });

    $('#modal-prioritise-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest(`/api/incidents/${incidentId}/prioritise`, {
          method: 'PATCH',
          body: {
            priority: $('#prio-priority').value,
            severity: $('#prio-severity').value,
            note: $('#prio-note').value.trim(),
          },
        });
        closeOpsModal();
        pushToast({ title: 'Incident Prioritised', body: `${shortId(incidentId)} is ready for dispatch.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  function openDispatchModal(incidentId) {
    const freeTeams = state.allTeams.filter((t) => t.isActive !== false && t.status === 'Available');
    const teamOpts = freeTeams.length
      ? freeTeams
          .map((t) => `<option value="${escapeHtml(t._id)}">${escapeHtml(t.name)} (${escapeHtml(t.teamType)})</option>`)
          .join('')
      : '<option value="">No available active teams</option>';

    openOpsModal({
      tag: 'COORDINATOR DISPATCH',
      title: `Dispatch Team to ${shortId(incidentId)}`,
      bodyHtml: `
        <form id="modal-dispatch-form" class="auth-form">
          <p class="muted-text" style="margin-bottom:0.85rem">Transitions incident from <strong>Prioritised</strong> &rarr; <strong>Dispatched</strong> and creates an active Assignment.</p>
          <div class="form-group">
            <label for="dispatch-team-id">Select Available Team</label>
            <select id="dispatch-team-id" required ${freeTeams.length ? '' : 'disabled'}>${teamOpts}</select>
          </div>
          <div class="form-group">
            <label for="dispatch-notes">Dispatch Notes (optional)</label>
            <textarea id="dispatch-notes" rows="2" maxlength="1000" placeholder="Staging or hazard instructions..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-full" ${freeTeams.length ? '' : 'disabled'}>Dispatch Selected Team</button>
        </form>
      `,
    });

    $('#modal-dispatch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest(`/api/incidents/${incidentId}/dispatch`, {
          method: 'PATCH',
          body: {
            teamId: $('#dispatch-team-id').value,
            notes: $('#dispatch-notes').value.trim(),
          },
        });
        closeOpsModal();
        pushToast({ title: 'Team Dispatched', body: `Response team dispatched to ${shortId(incidentId)}.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  function openResponderIncidentStatusModal(incidentId, targetStatus) {
    openOpsModal({
      tag: 'RESPONDER STATUS UPDATE',
      title: `Update ${shortId(incidentId)} to "${targetStatus}"`,
      bodyHtml: `
        <form id="modal-resp-status-form" class="auth-form">
          <div class="form-group">
            <label for="resp-status-note">Field Progress Note (optional)</label>
            <textarea id="resp-status-note" rows="3" maxlength="1000" placeholder="Enter field observations or resolution details..."></textarea>
          </div>
          <button type="submit" class="btn ${targetStatus === 'Resolved' ? 'btn-success' : 'btn-primary'} btn-full">
            Confirm "${escapeHtml(targetStatus)}"
          </button>
        </form>
      `,
    });

    $('#modal-resp-status-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest(`/api/incidents/${incidentId}/status`, {
          method: 'PATCH',
          body: { status: targetStatus, note: $('#resp-status-note').value.trim() },
        });
        closeOpsModal();
        pushToast({ title: 'Status Updated', body: `${shortId(incidentId)} marked ${targetStatus}.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  async function openViewTeamModal(teamId) {
    try {
      const res = await apiRequest(`/api/teams/${teamId}`);
      const team = res.data.team;
      const membersHtml =
        team.members?.length > 0
          ? team.members
              .map(
                (m) =>
                  `<li>${escapeHtml(m.name)} (${escapeHtml(m.email)}) ${
                    m.profile?.badgeNumber ? `— Badge ${escapeHtml(m.profile.badgeNumber)}` : ''
                  } ${m.profile?.phone ? `• ${escapeHtml(m.profile.phone)}` : ''}</li>`
              )
              .join('')
          : '<li class="muted-text">No members assigned.</li>';
      const incHtml =
        team.assignedIncidents?.length > 0
          ? team.assignedIncidents
              .map(
                (i) =>
                  `<li><strong>${escapeHtml(i.title)}</strong> (${escapeHtml(i.status)} • ${escapeHtml(
                    i.location?.borough || ''
                  )})</li>`
              )
              .join('')
          : '<li class="muted-text">No active assigned incidents.</li>';

      openOpsModal({
        tag: 'TEAM DETAILS',
        title: team.name,
        bodyHtml: `
          <div class="detail-grid">
            <div class="detail-item"><span class="detail-label">Team Type</span><span class="detail-val">${escapeHtml(team.teamType)}</span></div>
            <div class="detail-item"><span class="detail-label">Status</span><span class="detail-val">${escapeHtml(team.status)}</span></div>
            <div class="detail-item"><span class="detail-label">Base Location</span><span class="detail-val">${escapeHtml(team.baseLocation || '--')}</span></div>
            <div class="detail-item"><span class="detail-label">Active State</span><span class="detail-val">${team.isActive ? 'Active' : 'Inactive'}</span></div>
            <div class="detail-item"><span class="detail-label">Phone</span><span class="detail-val">${escapeHtml(team.contactInfo?.phone || '--')}</span></div>
            <div class="detail-item"><span class="detail-label">Radio Channel</span><span class="detail-val">${escapeHtml(team.contactInfo?.radioChannel || '--')}</span></div>
          </div>
          <h4 style="margin-bottom:0.4rem">Team Members</h4>
          <ul style="margin-left:1.2rem;margin-bottom:1rem;font-size:0.85rem">${membersHtml}</ul>
          <h4 style="margin-bottom:0.4rem">Assigned Incidents</h4>
          <ul style="margin-left:1.2rem;font-size:0.85rem">${incHtml}</ul>
        `,
      });
    } catch (err) {
      pushToast({ title: 'Team Lookup Failed', body: err.message, variant: 'severe' });
    }
  }

  async function openEditTeamModal(teamId) {
    try {
      const res = await apiRequest(`/api/teams/${teamId}`);
      const team = res.data.team;
      const currentMemberIds = new Set((team.members || []).map((m) => String(m._id || m)));

      const typeOpts = TEAM_TYPES.map((t) => `<option value="${t}" ${team.teamType === t ? 'selected' : ''}>${t}</option>`).join('');
      const memberChecks = state.respondersList.length
        ? state.respondersList
            .map(
              (u) => `
            <label class="checkbox-item">
              <input type="checkbox" name="edit-team-member" value="${escapeHtml(u._id)}" ${
                currentMemberIds.has(String(u._id)) ? 'checked' : ''
              } />
              <span>${escapeHtml(u.name)} ${u.profile?.badgeNumber ? `(${escapeHtml(u.profile.badgeNumber)})` : ''}</span>
            </label>
          `
            )
            .join('')
        : '<span class="muted-text">No active Responder users found.</span>';

      openOpsModal({
        tag: 'EDIT TEAM',
        title: `Edit Team: ${team.name}`,
        bodyHtml: `
          <form id="modal-edit-team-form" class="auth-form">
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-team-name">Team Name</label>
                <input id="edit-team-name" type="text" required minlength="2" maxlength="100" value="${escapeHtml(team.name)}" />
              </div>
              <div class="form-group">
                <label for="edit-team-type">Team Type</label>
                <select id="edit-team-type" required>${typeOpts}</select>
              </div>
            </div>
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-team-base">Base Location</label>
                <input id="edit-team-base" type="text" maxlength="200" value="${escapeHtml(team.baseLocation || '')}" />
              </div>
              <div class="form-group">
                <label for="edit-team-active">Active Status</label>
                <select id="edit-team-active">
                  <option value="true" ${team.isActive ? 'selected' : ''}>Active</option>
                  <option value="false" ${!team.isActive ? 'selected' : ''}>Inactive</option>
                </select>
              </div>
            </div>
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-team-phone">Contact Phone</label>
                <input id="edit-team-phone" type="text" maxlength="30" value="${escapeHtml(team.contactInfo?.phone || '')}" />
              </div>
              <div class="form-group">
                <label for="edit-team-radio">Radio Channel</label>
                <input id="edit-team-radio" type="text" maxlength="50" value="${escapeHtml(
                  team.contactInfo?.radioChannel || ''
                )}" />
              </div>
            </div>
            <div class="form-group">
              <label>Team Members (Active Responders)</label>
              <div class="checkbox-list">${memberChecks}</div>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Save Team Changes</button>
          </form>
        `,
      });

      $('#modal-edit-team-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        showFormError('#ops-modal-error', null);
        try {
          const members = Array.from(e.target.querySelectorAll('input[name="edit-team-member"]:checked')).map(
            (cb) => cb.value
          );
          await apiRequest(`/api/teams/${team._id}`, {
            method: 'PATCH',
            body: {
              name: $('#edit-team-name').value.trim(),
              teamType: $('#edit-team-type').value,
              baseLocation: $('#edit-team-base').value.trim(),
              isActive: $('#edit-team-active').value === 'true',
              contactInfo: {
                phone: $('#edit-team-phone').value.trim(),
                radioChannel: $('#edit-team-radio').value.trim(),
              },
              members,
            },
          });
          closeOpsModal();
          pushToast({ title: 'Team Updated', body: `Saved changes to ${$('#edit-team-name').value.trim()}.`, variant: 'success' });
          await syncAllData();
        } catch (err) {
          showFormError('#ops-modal-error', err);
          btn.disabled = false;
        }
      });
    } catch (err) {
      pushToast({ title: 'Failed to Load Team', body: err.message, variant: 'severe' });
    }
  }

  async function openViewAssignmentModal(assignmentId) {
    try {
      const res = await apiRequest(`/api/assignments/${assignmentId}`);
      const a = res.data.assignment;
      openOpsModal({
        tag: 'ASSIGNMENT DETAILS',
        title: `Assignment ${shortId(a._id)}`,
        bodyHtml: `
          <div class="detail-grid">
            <div class="detail-item"><span class="detail-label">Assignment Status</span><span class="detail-val">${escapeHtml(a.status)}</span></div>
            <div class="detail-item"><span class="detail-label">Assigned Team</span><span class="detail-val">${escapeHtml(a.team?.name || '--')} (${escapeHtml(a.team?.status || '')})</span></div>
            <div class="detail-item"><span class="detail-label">Incident</span><span class="detail-val">${escapeHtml(a.incident?.title || '--')}</span></div>
            <div class="detail-item"><span class="detail-label">Incident Status</span><span class="detail-val">${escapeHtml(a.incident?.status || '--')}</span></div>
            <div class="detail-item"><span class="detail-label">Assigned By</span><span class="detail-val">${escapeHtml(a.assignedBy?.name || '--')}</span></div>
            <div class="detail-item"><span class="detail-label">Assigned At</span><span class="detail-val">${escapeHtml(formatDateTime(a.assignedAt))}</span></div>
            <div class="detail-item"><span class="detail-label">Completed At</span><span class="detail-val">${escapeHtml(formatDateTime(a.completedAt))}</span></div>
            <div class="detail-item"><span class="detail-label">Location</span><span class="detail-val">${escapeHtml(a.incident?.location?.address || '--')}</span></div>
          </div>
          <div class="detail-item">
            <span class="detail-label">Dispatch Notes</span>
            <span class="detail-val">${escapeHtml(a.notes || 'None')}</span>
          </div>
        `,
      });
    } catch (err) {
      pushToast({ title: 'Assignment Lookup Failed', body: err.message, variant: 'severe' });
    }
  }

  function openAssignmentStatusModal(assignmentId, targetStatus) {
    openOpsModal({
      tag: 'ASSIGNMENT WORKFLOW',
      title: `Set Assignment ${shortId(assignmentId)} to "${targetStatus}"`,
      bodyHtml: `
        <form id="modal-assign-status-form" class="auth-form">
          <div class="form-group">
            <label for="assign-status-notes">Notes (optional)</label>
            <textarea id="assign-status-notes" rows="3" maxlength="1000" placeholder="Add status or handoff notes..."></textarea>
          </div>
          <button type="submit" class="btn ${targetStatus === 'Cancelled' ? 'btn-danger' : 'btn-primary'} btn-full">
            Confirm "${escapeHtml(targetStatus)}"
          </button>
        </form>
      `,
    });

    $('#modal-assign-status-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest(`/api/assignments/${assignmentId}/status`, {
          method: 'PATCH',
          body: { status: targetStatus, notes: $('#assign-status-notes').value.trim() },
        });
        closeOpsModal();
        pushToast({ title: 'Assignment Updated', body: `Assignment set to ${targetStatus}.`, variant: 'success' });
        await syncAllData();
      } catch (err) {
        showFormError('#ops-modal-error', err);
        btn.disabled = false;
      }
    });
  }

  async function openEditUserModal(userId) {
    try {
      const res = await apiRequest(`/api/users/${userId}`);
      const u = res.data.user;
      const isSelf = String(u._id) === String(state.currentUser?._id);
      const isPersonnel = u.authProvider === 'local' && u.role !== 'Reporter';

      const teamOpts = [
        `<option value="">Unassigned</option>`,
        ...state.allTeams
          .filter((t) => t.isActive !== false)
          .map(
            (t) =>
              `<option value="${escapeHtml(t._id)}" ${
                String(u.team?._id || u.team || '') === String(t._id) ? 'selected' : ''
              }>${escapeHtml(t.name)}</option>`
          ),
      ].join('');

      openOpsModal({
        tag: 'USER PROFILE',
        title: `User Profile: ${u.name}`,
        bodyHtml: `
          <form id="modal-edit-user-form" class="auth-form">
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-u-name">Full Name</label>
                <input id="edit-u-name" type="text" required minlength="2" maxlength="100" value="${escapeHtml(u.name)}" />
              </div>
              <div class="form-group">
                <label>Email</label>
                <input type="text" disabled value="${escapeHtml(u.email)}" />
              </div>
            </div>
            <div class="form-row three-col">
              <div class="form-group">
                <label for="edit-u-role">Role</label>
                <select id="edit-u-role" ${isSelf || !isPersonnel ? 'disabled' : ''}>
                  ${
                    isPersonnel
                      ? `<option value="Coordinator" ${u.role === 'Coordinator' ? 'selected' : ''}>Coordinator</option>
                         <option value="Responder" ${u.role === 'Responder' ? 'selected' : ''}>Responder</option>`
                      : `<option value="Reporter" selected>Reporter</option>`
                  }
                </select>
              </div>
              <div class="form-group">
                <label for="edit-u-team">Team (Responders)</label>
                <select id="edit-u-team" ${u.role !== 'Responder' ? 'disabled' : ''}>${teamOpts}</select>
              </div>
              <div class="form-group">
                <label for="edit-u-active">Account Status</label>
                <select id="edit-u-active" ${isSelf ? 'disabled' : ''}>
                  <option value="true" ${u.isActive ? 'selected' : ''}>Active</option>
                  <option value="false" ${!u.isActive ? 'selected' : ''}>Inactive</option>
                </select>
              </div>
            </div>
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-u-phone">Phone</label>
                <input id="edit-u-phone" type="text" maxlength="30" value="${escapeHtml(u.profile?.phone || '')}" />
              </div>
              <div class="form-group">
                <label for="edit-u-badge">Badge Number</label>
                <input id="edit-u-badge" type="text" maxlength="50" value="${escapeHtml(u.profile?.badgeNumber || '')}" />
              </div>
            </div>
            <div class="form-row two-col">
              <div class="form-group">
                <label for="edit-u-dept">Department</label>
                <input id="edit-u-dept" type="text" maxlength="100" value="${escapeHtml(u.profile?.department || '')}" />
              </div>
              <div class="form-group">
                <label for="edit-u-address">Address</label>
                <input id="edit-u-address" type="text" maxlength="250" value="${escapeHtml(u.profile?.address || '')}" />
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Save User Changes</button>
          </form>
        `,
      });

      const roleSel = $('#edit-u-role');
      const teamSel = $('#edit-u-team');
      roleSel.addEventListener('change', () => {
        const isResp = roleSel.value === 'Responder';
        teamSel.disabled = !isResp;
        if (!isResp) teamSel.value = '';
      });

      $('#modal-edit-user-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        showFormError('#ops-modal-error', null);
        try {
          const payload = {
            name: $('#edit-u-name').value.trim(),
            profile: {
              phone: $('#edit-u-phone').value.trim(),
              badgeNumber: $('#edit-u-badge').value.trim(),
              department: $('#edit-u-dept').value.trim(),
              address: $('#edit-u-address').value.trim(),
            },
          };

          if (!isSelf) {
            payload.isActive = $('#edit-u-active').value === 'true';
            if (isPersonnel) {
              payload.role = roleSel.value;
            }
          }
          if (roleSel.value === 'Responder') {
            payload.team = teamSel.value || null;
          }

          const updatedRes = await apiRequest(`/api/users/${u._id}`, { method: 'PATCH', body: payload });
          if (isSelf && updatedRes?.data?.user) {
            state.currentUser = updatedRes.data.user;
            state.profileDirty = false;
          }
          closeOpsModal();
          pushToast({ title: 'User Updated', body: `Updated account for ${u.email}.`, variant: 'success' });
          await syncAllData();
        } catch (err) {
          showFormError('#ops-modal-error', err);
          btn.disabled = false;
        }
      });
    } catch (err) {
      pushToast({ title: 'User Lookup Failed', body: err.message, variant: 'severe' });
    }
  }

  // =========================================================
  // Event Binding
  // =========================================================

  function bindEvents() {
    $('#mobile-menu-btn').addEventListener('click', () => {
      const nav = $('#main-nav');
      const expanded = nav.classList.toggle('open');
      $('#mobile-menu-btn').setAttribute('aria-expanded', String(expanded));
    });

    $$('#main-nav .nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        $$('#main-nav .nav-link').forEach((l) => l.classList.remove('active'));
        link.classList.add('active');
        const nav = $('#main-nav');
        if (nav.classList.contains('open')) {
          nav.classList.remove('open');
          $('#mobile-menu-btn').setAttribute('aria-expanded', 'false');
        }
      });
    });

    $('#sync-now-btn').addEventListener('click', () => {
      syncAllData();
    });

    // Auth Modal & Native Dialog Support
    $('#open-signin-btn').addEventListener('click', () => openAuthModal('Reporter', 'login'));
    $('#open-register-btn').addEventListener('click', () => openAuthModal('Reporter', 'register'));
    $('#close-auth-modal').addEventListener('click', closeAuthModal);
    $('#close-ops-modal').addEventListener('click', closeOpsModal);

    $('#ops-modal').addEventListener('close', () => {
      $('#ops-modal-body').innerHTML = '';
      showFormError('#ops-modal-error', null);
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outsideDialog = (e, dialog) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      $$('dialog[closedby="any"]').forEach((dialog) => {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = outsideDialog(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && outsideDialog(e, dialog)) dialog.close();
        });
      });
    }

    $$('.role-select-card').forEach((card) => {
      card.addEventListener('click', () => {
        state.modalRole = card.dataset.authRole;
        showFormError('#auth-modal-error', null);
        updateAuthModalView();
      });
    });

    $$('[data-reporter-mode]').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.reporterAuthMode = tab.dataset.reporterMode === 'register' ? 'register' : 'login';
        showFormError('#auth-modal-error', null);
        updateAuthModalView();
      });
    });

    $$('[data-toggle-password]').forEach((toggleBtn) => {
      toggleBtn.addEventListener('click', () => {
        const input = document.getElementById(toggleBtn.dataset.togglePassword);
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        toggleBtn.setAttribute('aria-pressed', String(!showing));
        toggleBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        toggleBtn.textContent = showing ? 'Show' : 'Hide';
      });
    });

    // Google OAuth Sign-In (GET /api/auth/google)
    $('#google-oauth-btn').addEventListener('click', () => {
      if (!state.googleOAuthConfigured) return;
      window.location.href = '/api/auth/google';
    });

    async function completeAuthSuccess(user, toastTitle, toastBody) {
      state.currentUser = user;
      state.profileDirty = false;
      resetAllFilters();
      state.workspaceRole = user.role;
      closeAuthModal();
      startPolling();
      await syncAllData();
      renderProfileDesk(true);
      pushToast({ title: toastTitle, body: toastBody, variant: 'success' });
    }

    // Reporter Email/Password Sign-In (POST /api/auth/login)
    $('#reporter-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#reporter-login-submit');
      btn.disabled = true;
      showFormError('#auth-modal-error', null);

      try {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: $('#reporter-login-email').value.trim(),
            password: $('#reporter-login-password').value,
          },
        });
        $('#reporter-login-password').value = '';
        await completeAuthSuccess(
          res.data.user,
          `Signed In (${res.data.user.role})`,
          `Authenticated as ${res.data.user.name}.`
        );
      } catch (err) {
        showFormError('#auth-modal-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Reporter Registration (POST /api/auth/register)
    $('#reporter-register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#reporter-register-submit');
      btn.disabled = true;
      showFormError('#auth-modal-error', null);

      try {
        const phone = $('#reporter-reg-phone').value.trim();
        const payload = {
          name: $('#reporter-reg-name').value.trim(),
          email: $('#reporter-reg-email').value.trim(),
          password: $('#reporter-reg-password').value,
        };
        if (phone) {
          payload.profile = { phone };
        }
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: payload,
        });
        e.target.reset();
        await completeAuthSuccess(
          res.data.user,
          'Account Created',
          `Welcome, ${res.data.user.name}. You are signed in as Reporter.`
        );
      } catch (err) {
        showFormError('#auth-modal-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Coordinator / Responder Sign-In (POST /api/auth/login)
    $('#local-auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#local-submit-btn');
      btn.disabled = true;
      showFormError('#auth-modal-error', null);

      try {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: {
            email: $('#local-email').value.trim(),
            password: $('#local-password').value,
          },
        });
        $('#local-password').value = '';
        await completeAuthSuccess(
          res.data.user,
          `Signed In (${res.data.user.role})`,
          `Authenticated as ${res.data.user.name}.`
        );
      } catch (err) {
        showFormError('#auth-modal-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Sign Out (POST /api/auth/logout)
    $('#signout-btn').addEventListener('click', async () => {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      } catch {
        // Proceed with local clear if session already invalid
      }
      state.currentUser = null;
      state.profileDirty = false;
      state.dismissedSevereIds.clear();
      state.knownSevereIds.clear();
      state.workspaceRole = 'Reporter';
      resetAllFilters();
      stopPolling();
      updateSevereBanner();
      await syncAllData({ silent: true });
      pushToast({ title: 'Signed Out', body: 'Session closed cleanly.' });
    });

    $('#open-profile-btn').addEventListener('click', () => {
      state.workspaceRole = 'Profile';
      state.profileDirty = false;
      renderWorkspaceTabs();
      refreshMyProfile();
      $('#role-workspace').scrollIntoView({ behavior: 'smooth' });
    });

    // Hero & Banner Actions
    $('#hero-report-btn').addEventListener('click', () => {
      state.workspaceRole = 'Reporter';
      renderWorkspaceTabs();
      $('#role-workspace').scrollIntoView({ behavior: 'smooth' });
      if (state.currentUser?.role === 'Reporter') {
        $('#inc-title').focus();
      } else {
        openAuthModal('Reporter');
      }
    });

    $('#hero-auth-btn').addEventListener('click', () => {
      if (state.currentUser) {
        state.workspaceRole = state.currentUser.role;
        renderWorkspaceTabs();
        $('#role-workspace').scrollIntoView({ behavior: 'smooth' });
      } else {
        openAuthModal('Reporter');
      }
    });

    $('#severe-track-btn').addEventListener('click', async () => {
      const targetId = $('#severe-flash-banner').dataset.incidentId;
      if (targetId) {
        state.selectedIncidentId = targetId;
        await loadIncidentDetail(targetId);
        renderAll();
      }
      $('#tracker-section').scrollIntoView({ behavior: 'smooth' });
    });

    $('#severe-dismiss-btn').addEventListener('click', () => {
      const targetId = $('#severe-flash-banner').dataset.incidentId;
      if (targetId) state.dismissedSevereIds.add(targetId);
      $('#severe-flash-banner').classList.add('hidden');
    });

    // Incident Filter Controls
    $$('#incident-status-filters .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#incident-status-filters .filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        state.incidentFilters.status = pill.dataset.statusFilter;
        state.incidentFilters.page = 1;
        syncAllData();
      });
    });

    $('#filter-category').addEventListener('change', (e) => {
      state.incidentFilters.category = e.target.value;
      state.incidentFilters.page = 1;
      syncAllData();
    });
    $('#filter-severity').addEventListener('change', (e) => {
      state.incidentFilters.severity = e.target.value;
      state.incidentFilters.page = 1;
      syncAllData();
    });
    $('#filter-priority').addEventListener('change', (e) => {
      state.incidentFilters.priority = e.target.value;
      state.incidentFilters.page = 1;
      syncAllData();
    });
    $('#filter-borough').addEventListener('change', (e) => {
      state.incidentFilters.borough = e.target.value;
      state.incidentFilters.page = 1;
      syncAllData();
    });

    $('#inc-prev-page').addEventListener('click', () => {
      if (state.incidentFilters.page > 1) {
        state.incidentFilters.page -= 1;
        syncAllData();
      }
    });
    $('#inc-next-page').addEventListener('click', () => {
      if (state.incidentFilters.page < state.incidentsMeta.totalPages) {
        state.incidentFilters.page += 1;
        syncAllData();
      }
    });
    $('#coord-inc-prev').addEventListener('click', () => {
      if (state.incidentFilters.page > 1) {
        state.incidentFilters.page -= 1;
        syncAllData();
      }
    });
    $('#coord-inc-next').addEventListener('click', () => {
      if (state.incidentFilters.page < state.incidentsMeta.totalPages) {
        state.incidentFilters.page += 1;
        syncAllData();
      }
    });

    // Workspace Tabs
    $$('.role-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.workspaceRole = tab.dataset.workspaceRole;
        renderWorkspaceTabs();
        if (state.workspaceRole === 'Profile') {
          state.profileDirty = false;
          refreshMyProfile();
        }
      });
    });

    // Coordinator Sub-Tabs
    $$('[data-coord-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.coordSubTab = btn.dataset.coordTab;
        renderCoordinatorDesk();
      });
    });

    // Responder Sub-Tabs
    $$('[data-resp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.respSubTab = btn.dataset.respTab;
        renderResponderDesk();
      });
    });

    // Reporter Create Incident Form (POST /api/incidents)
    $('#report-incident-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError('#reporter-form-error', null);
      const btn = $('#submit-incident-btn');
      btn.disabled = true;

      try {
        const location = {
          address: $('#inc-address').value.trim(),
          borough: $('#inc-borough').value,
        };
        const landmark = $('#inc-landmark').value.trim();
        if (landmark) location.landmark = landmark;

        const rawLat = $('#inc-lat').value.trim();
        const rawLng = $('#inc-lng').value.trim();
        if (rawLat !== '' || rawLng !== '') {
          const coords = {};
          if (rawLat !== '') coords.lat = Number(rawLat);
          if (rawLng !== '') coords.lng = Number(rawLng);
          location.coordinates = coords;
        }

        const res = await apiRequest('/api/incidents', {
          method: 'POST',
          body: {
            title: $('#inc-title').value.trim(),
            category: $('#inc-category').value,
            severity: $('#inc-severity').value,
            description: $('#inc-description').value.trim(),
            location,
          },
        });

        e.target.reset();
        state.selectedIncidentId = res.data.incident._id;
        await syncAllData();
        pushToast({
          title: `Incident Reported (${shortId(res.data.incident._id)})`,
          body: 'Report persisted to database and queued for Coordinator review.',
          variant: 'success',
        });
        $('#tracker-section').scrollIntoView({ behavior: 'smooth' });
      } catch (err) {
        showFormError('#reporter-form-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Coordinator Create Team Form (POST /api/teams)
    $('#create-team-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError('#team-form-error', null);
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;

      try {
        const members = Array.from(e.target.querySelectorAll('input[name="create-team-member"]:checked')).map(
          (cb) => cb.value
        );
        await apiRequest('/api/teams', {
          method: 'POST',
          body: {
            name: $('#team-name').value.trim(),
            teamType: $('#team-type').value,
            status: $('#team-status').value,
            baseLocation: $('#team-base').value.trim(),
            contactInfo: {
              phone: $('#team-phone').value.trim(),
              radioChannel: $('#team-radio').value.trim(),
            },
            members,
          },
        });
        e.target.reset();
        await syncAllData();
        pushToast({ title: 'Team Created', body: 'New response team registered.', variant: 'success' });
      } catch (err) {
        showFormError('#team-form-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Team Filters & Pagination
    $('#coord-team-filter-status').addEventListener('change', (e) => {
      state.teamFilters.status = e.target.value;
      state.teamFilters.page = 1;
      syncAllData();
    });
    $('#coord-team-filter-type').addEventListener('change', (e) => {
      state.teamFilters.teamType = e.target.value;
      state.teamFilters.page = 1;
      syncAllData();
    });
    $('#coord-team-filter-active').addEventListener('change', (e) => {
      state.teamFilters.isActive = e.target.value;
      state.teamFilters.page = 1;
      syncAllData();
    });
    $('#teams-prev-page').addEventListener('click', () => {
      if (state.teamFilters.page > 1) {
        state.teamFilters.page -= 1;
        syncAllData();
      }
    });
    $('#teams-next-page').addEventListener('click', () => {
      if (state.teamFilters.page < state.teamsMeta.totalPages) {
        state.teamFilters.page += 1;
        syncAllData();
      }
    });

    // Coordinator Create Assignment Form (POST /api/assignments)
    $('#create-assignment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError('#assignment-form-error', null);
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;

      try {
        const incidentId = $('#assign-incident-select').value;
        const teamId = $('#assign-team-select').value;
        if (!incidentId || !teamId) {
          throw new Error('Select both a Prioritised incident and an Available active team.');
        }
        await apiRequest('/api/assignments', {
          method: 'POST',
          body: {
            incidentId,
            teamId,
            notes: $('#assign-notes').value.trim(),
          },
        });
        $('#assign-notes').value = '';
        await syncAllData();
        pushToast({ title: 'Assignment Created', body: 'Team dispatched and assignment logged.', variant: 'success' });
      } catch (err) {
        showFormError('#assignment-form-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Assignment Filters & Pagination
    $('#coord-assign-filter-status').addEventListener('change', (e) => {
      state.assignmentFilters.status = e.target.value;
      state.assignmentFilters.page = 1;
      syncAllData();
    });
    $('#coord-assign-filter-team').addEventListener('change', (e) => {
      state.assignmentFilters.team = e.target.value;
      state.assignmentFilters.page = 1;
      syncAllData();
    });
    $('#coord-assign-prev').addEventListener('click', () => {
      if (state.assignmentFilters.page > 1) {
        state.assignmentFilters.page -= 1;
        syncAllData();
      }
    });
    $('#coord-assign-next').addEventListener('click', () => {
      if (state.assignmentFilters.page < state.assignmentsMeta.totalPages) {
        state.assignmentFilters.page += 1;
        syncAllData();
      }
    });

    $('#resp-assign-filter-status').addEventListener('change', (e) => {
      state.assignmentFilters.status = e.target.value;
      state.assignmentFilters.page = 1;
      syncAllData();
    });
    $('#resp-assign-prev').addEventListener('click', () => {
      if (state.assignmentFilters.page > 1) {
        state.assignmentFilters.page -= 1;
        syncAllData();
      }
    });
    $('#resp-assign-next').addEventListener('click', () => {
      if (state.assignmentFilters.page < state.assignmentsMeta.totalPages) {
        state.assignmentFilters.page += 1;
        syncAllData();
      }
    });

    // Coordinator Provision User Form (POST /api/users)
    $('#new-user-role').addEventListener('change', (e) => {
      const isResp = e.target.value === 'Responder';
      $('#new-user-team').disabled = !isResp;
      if (!isResp) $('#new-user-team').value = '';
    });

    $('#create-user-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError('#user-form-error', null);
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;

      try {
        const role = $('#new-user-role').value;
        const payload = {
          name: $('#new-user-name').value.trim(),
          email: $('#new-user-email').value.trim(),
          password: $('#new-user-password').value,
          role,
          profile: {
            badgeNumber: $('#new-user-badge').value.trim(),
            department: $('#new-user-department').value.trim(),
            phone: $('#new-user-phone').value.trim(),
            address: $('#new-user-address').value.trim(),
          },
        };
        const teamVal = $('#new-user-team').value;
        if (role === 'Responder' && teamVal) {
          payload.team = teamVal;
        }
        await apiRequest('/api/users', { method: 'POST', body: payload });
        e.target.reset();
        $('#new-user-role').value = 'Responder';
        $('#new-user-team').disabled = false;
        await syncAllData();
        pushToast({ title: 'User Provisioned', body: `${payload.email} (${role}) created.`, variant: 'success' });
      } catch (err) {
        showFormError('#user-form-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // User Filters & Pagination
    let userSearchDebounce = null;
    $('#coord-user-search').addEventListener('input', (e) => {
      clearTimeout(userSearchDebounce);
      userSearchDebounce = setTimeout(() => {
        state.userFilters.search = e.target.value.trim();
        state.userFilters.page = 1;
        syncAllData();
      }, 280);
    });
    $('#coord-user-filter-role').addEventListener('change', (e) => {
      state.userFilters.role = e.target.value;
      state.userFilters.page = 1;
      syncAllData();
    });
    $('#coord-user-filter-active').addEventListener('change', (e) => {
      state.userFilters.isActive = e.target.value;
      state.userFilters.page = 1;
      syncAllData();
    });
    $('#coord-users-prev').addEventListener('click', () => {
      if (state.userFilters.page > 1) {
        state.userFilters.page -= 1;
        syncAllData();
      }
    });
    $('#coord-users-next').addEventListener('click', () => {
      if (state.userFilters.page < state.usersMeta.totalPages) {
        state.userFilters.page += 1;
        syncAllData();
      }
    });

    // Self Profile Update (PATCH /api/users/:id)
    $('#self-profile-form').addEventListener('input', () => {
      state.profileDirty = true;
    });

    $('#self-profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.currentUser) return;
      showFormError('#self-profile-error', null);
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;

      try {
        const res = await apiRequest(`/api/users/${state.currentUser._id}`, {
          method: 'PATCH',
          body: {
            name: $('#self-name').value.trim(),
            profile: {
              phone: $('#self-phone').value.trim(),
              badgeNumber: $('#self-badge').value.trim(),
              department: $('#self-department').value.trim(),
              avatar: $('#self-avatar').value.trim(),
              address: $('#self-address').value.trim(),
            },
          },
        });
        state.currentUser = res.data.user;
        state.profileDirty = false;
        renderAll();
        renderProfileDesk(true);
        pushToast({ title: 'Profile Saved', body: 'Your profile information has been updated.', variant: 'success' });
      } catch (err) {
        showFormError('#self-profile-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Change Password Form (PATCH /api/users/me/password)
    $('#change-password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showFormError('#password-form-error', null);
      const currentPassword = $('#pw-current').value;
      const newPassword = $('#pw-new').value;
      const confirmPw = $('#pw-confirm').value;

      if (newPassword !== confirmPw) {
        showFormError('#password-form-error', { message: 'New password and confirmation do not match.' });
        return;
      }

      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await apiRequest('/api/users/me/password', {
          method: 'PATCH',
          body: { currentPassword, newPassword },
        });
        e.target.reset();
        pushToast({ title: 'Password Updated', body: 'Your account password has been changed.', variant: 'success' });
      } catch (err) {
        showFormError('#password-form-error', err);
      } finally {
        btn.disabled = false;
      }
    });

    // Delegated Clicks across lists, tracker, tables, and cards
    document.addEventListener('click', async (e) => {
      const authTrigger = e.target.closest('[data-open-auth]');
      if (authTrigger) {
        openAuthModal(authTrigger.dataset.openAuth || 'Reporter');
        return;
      }

      const selectInc = e.target.closest('[data-select-incident]');
      if (selectInc) {
        state.selectedIncidentId = selectInc.dataset.selectIncident;
        await loadIncidentDetail(state.selectedIncidentId);
        renderDeliveryTracker();
        renderNYCMap();
        renderIncidentList();
        renderTeamsPanel();
        return;
      }

      const editInc = e.target.closest('[data-edit-inc]');
      if (editInc) {
        openEditIncidentModal(editInc.dataset.editInc);
        return;
      }

      const delInc = e.target.closest('[data-delete-inc]');
      if (delInc) {
        const id = delInc.dataset.deleteInc;
        openConfirmModal({
          tag: 'CONFIRM DELETE',
          title: `Delete Incident ${shortId(id)}?`,
          message: 'This action permanently removes the incident record.',
          confirmLabel: 'Delete Incident',
          onConfirm: async () => {
            await apiRequest(`/api/incidents/${id}`, { method: 'DELETE' });
            if (state.selectedIncidentId === id) state.selectedIncidentId = null;
            pushToast({ title: 'Incident Deleted', body: `${shortId(id)} removed.` });
            await syncAllData();
          },
        });
        return;
      }

      const reviewInc = e.target.closest('[data-review-inc]');
      if (reviewInc) {
        openReviewModal(reviewInc.dataset.reviewInc);
        return;
      }

      const prioInc = e.target.closest('[data-prioritise-inc]');
      if (prioInc) {
        openPrioritiseModal(prioInc.dataset.prioritiseInc);
        return;
      }

      const dispatchInc = e.target.closest('[data-dispatch-inc]');
      if (dispatchInc) {
        openDispatchModal(dispatchInc.dataset.dispatchInc);
        return;
      }

      const quickDisp = e.target.closest('[data-quick-dispatch-inc]');
      if (quickDisp) {
        const incId = quickDisp.dataset.quickDispatchInc;
        const teamId = quickDisp.dataset.quickDispatchTeam;
        try {
          await apiRequest(`/api/incidents/${incId}/dispatch`, {
            method: 'PATCH',
            body: { teamId },
          });
          pushToast({ title: 'Team Dispatched', body: `Dispatched to ${shortId(incId)}.`, variant: 'success' });
          await syncAllData();
        } catch (err) {
          pushToast({ title: 'Dispatch Error', body: err.message, variant: 'severe' });
        }
        return;
      }

      const respStatus = e.target.closest('[data-responder-status]');
      if (respStatus) {
        openResponderIncidentStatusModal(respStatus.dataset.responderStatus, respStatus.dataset.targetStatus);
        return;
      }

      const viewTeam = e.target.closest('[data-view-team]');
      if (viewTeam) {
        openViewTeamModal(viewTeam.dataset.viewTeam);
        return;
      }

      const editTeam = e.target.closest('[data-edit-team]');
      if (editTeam) {
        openEditTeamModal(editTeam.dataset.editTeam);
        return;
      }

      const delTeam = e.target.closest('[data-delete-team]');
      if (delTeam) {
        const id = delTeam.dataset.deleteTeam;
        openConfirmModal({
          tag: 'CONFIRM DELETE',
          title: 'Delete Response Team?',
          message: 'Teams with active assigned incidents or assignments cannot be deleted.',
          confirmLabel: 'Delete Team',
          onConfirm: async () => {
            await apiRequest(`/api/teams/${id}`, { method: 'DELETE' });
            pushToast({ title: 'Team Deleted', body: 'Response team removed.' });
            await syncAllData();
          },
        });
        return;
      }

      const viewAssign = e.target.closest('[data-view-assignment]');
      if (viewAssign) {
        openViewAssignmentModal(viewAssign.dataset.viewAssignment);
        return;
      }

      const cancelAssign = e.target.closest('[data-cancel-assignment]');
      if (cancelAssign) {
        openAssignmentStatusModal(cancelAssign.dataset.cancelAssignment, 'Cancelled');
        return;
      }

      const respAssign = e.target.closest('[data-resp-assignment-status]');
      if (respAssign) {
        openAssignmentStatusModal(respAssign.dataset.respAssignmentStatus, respAssign.dataset.targetStatus);
        return;
      }

      const viewUser = e.target.closest('[data-view-user]');
      if (viewUser) {
        openEditUserModal(viewUser.dataset.viewUser);
      }
    });

    // Delegated Change for Team Status dropdowns (PATCH /api/teams/:id/status)
    document.addEventListener('change', async (e) => {
      const teamStatusSel = e.target.closest('[data-team-status-select]');
      if (teamStatusSel) {
        const teamId = teamStatusSel.dataset.teamStatusSelect;
        const newStatus = teamStatusSel.value;
        try {
          await apiRequest(`/api/teams/${teamId}/status`, {
            method: 'PATCH',
            body: { status: newStatus },
          });
          pushToast({ title: 'Team Status Updated', body: `Status changed to ${newStatus}.`, variant: 'success' });
          await syncAllData();
        } catch (err) {
          pushToast({ title: 'Team Status Rejected', body: err.message, variant: 'severe' });
          await syncAllData({ silent: true });
        }
      }
    });
  }

  // =========================================================
  // Initialization & OAuth Callback Handling
  // =========================================================

  async function init() {
    bindEvents();

    // Handle Google OAuth callback redirects (/login?error=... or /dashboard)
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    const wasDashboardRedirect = window.location.pathname === '/dashboard';

    if (window.location.pathname !== '/' || window.location.search) {
      window.history.replaceState({}, '', '/');
    }

    try {
      const statusRes = await apiRequest('/api/auth/status');
      state.googleOAuthConfigured = Boolean(statusRes.data?.googleOAuthConfigured);
      state.currentUser = statusRes.data?.authenticated ? statusRes.data.user : null;
      if (state.currentUser) {
        state.workspaceRole = state.currentUser.role;
        startPolling();
      }
    } catch {
      state.currentUser = null;
    }

    await syncAllData({ silent: true });

    if (oauthError) {
      openAuthModal('Reporter');
      showFormError('#auth-modal-error', { message: oauthError });
      pushToast({ title: 'Google Authentication Failed', body: oauthError, variant: 'severe' });
    } else if (wasDashboardRedirect && state.currentUser) {
      pushToast({
        title: `Welcome, ${state.currentUser.name}`,
        body: 'Authenticated via Google OAuth 2.0.',
        variant: 'success',
      });
    }
  }

  init();
})();
