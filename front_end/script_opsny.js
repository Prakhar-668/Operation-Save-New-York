(() => {
  'use strict';

  const STAGES = ['Reported', 'Prioritized', 'Dispatched', 'On Scene', 'Resolved'];

  const BOROUGH_COORDS = {
    Manhattan: { x: 238, y: 155 },
    Brooklyn: { x: 310, y: 295 },
    Queens: { x: 455, y: 185 },
    'The Bronx': { x: 372, y: 68 },
    'Staten Island': { x: 105, y: 305 },
  };

  // Simulated initial Response Teams
  const teams = [
    {
      id: 'UNIT-A4',
      name: 'Rescue Unit Alpha-4',
      lead: 'Capt. Elena Vance',
      specialty: 'Fire & Structural',
      sector: 'Manhattan',
      status: 'En Route',
      assignedIncidentId: 'OSNY-4092',
      x: 248,
      y: 112,
    },
    {
      id: 'UNIT-B2',
      name: 'HazMat Bravo-2',
      lead: 'Lt. Marcus Cole',
      specialty: 'HazMat & Gas',
      sector: 'Brooklyn',
      status: 'On Scene',
      assignedIncidentId: 'OSNY-4089',
      x: 292,
      y: 266,
    },
    {
      id: 'UNIT-C9',
      name: 'MedEvac Charlie-9',
      lead: 'Dr. Priya Nair',
      specialty: 'Trauma & Medical',
      sector: 'Queens',
      status: 'Available',
      assignedIncidentId: null,
      x: 425,
      y: 168,
    },
    {
      id: 'UNIT-D7',
      name: 'GridOps Delta-7',
      lead: 'Sgt. Devon Brooks',
      specialty: 'Power & Transit',
      sector: 'Manhattan',
      status: 'Available',
      assignedIncidentId: null,
      x: 226,
      y: 205,
    },
    {
      id: 'UNIT-E1',
      name: 'SwiftWater Echo-1',
      lead: 'Lt. Hannah Park',
      specialty: 'Flood & Rescue',
      sector: 'The Bronx',
      status: 'Available',
      assignedIncidentId: null,
      x: 356,
      y: 72,
    },
    {
      id: 'UNIT-F3',
      name: 'Rapid Response Foxtrot-3',
      lead: 'Ofc. Luis Rivera',
      specialty: 'All-Hazard Support',
      sector: 'Staten Island',
      status: 'Available',
      assignedIncidentId: null,
      x: 108,
      y: 294,
    },
  ];

  // Simulated initial Incidents
  const incidents = [
    {
      id: 'OSNY-4092',
      title: 'Substation Transformer Fire — 8th Ave & W 34th St',
      category: 'Structural Fire',
      borough: 'Manhattan',
      address: 'Midtown West, Manhattan',
      priority: 'critical',
      stageIndex: 2, // Dispatched
      etaMinutes: 3,
      distanceMiles: '0.7 mi',
      reporter: 'Citizen (Google OAuth)',
      reportedAgo: '4 mins ago',
      assignedTeamId: 'UNIT-A4',
      x: 236,
      y: 148,
      notes: 'Smoke billowing near Penn Station entrance; power fluctuations reported.',
      timeline: [
        { text: 'Rescue Unit Alpha-4 is 0.7 mi away (En Route)', time: '09:14 AM' },
        { text: 'Coordinator assigned Priority: CRITICAL & dispatched Alpha-4', time: '09:12 AM' },
        { text: 'Incident submitted via Passport Google OAuth 2.0', time: '09:10 AM' },
      ],
    },
    {
      id: 'OSNY-4089',
      title: 'Gas Main Rupture — Atlantic Ave & Flatbush',
      category: 'HazMat / Gas Leak',
      borough: 'Brooklyn',
      address: 'Downtown Brooklyn',
      priority: 'critical',
      stageIndex: 3, // On Scene
      etaMinutes: 0,
      distanceMiles: 'On location',
      reporter: 'Maya Lin (Google OAuth)',
      reportedAgo: '14 mins ago',
      assignedTeamId: 'UNIT-B2',
      x: 288,
      y: 262,
      notes: 'Strong odor detected near construction trench; perimeter cordoned.',
      timeline: [
        { text: 'HazMat Bravo-2 arrived On Scene — shutting main valve', time: '09:08 AM' },
        { text: 'Coordinator flagged Severe Spot & dispatched Bravo-2', time: '09:02 AM' },
        { text: 'Incident reported by verified citizen reporter', time: '08:58 AM' },
      ],
    },
    {
      id: 'OSNY-4086',
      title: 'Signal Failure & Collision — Queens Blvd & 71st Ave',
      category: 'Transit / Traffic',
      borough: 'Queens',
      address: 'Forest Hills, Queens',
      priority: 'high',
      stageIndex: 1, // Prioritized
      etaMinutes: null,
      distanceMiles: 'Awaiting unit',
      reporter: 'Samir Patel (Google OAuth)',
      reportedAgo: '19 mins ago',
      assignedTeamId: null,
      x: 448,
      y: 196,
      notes: 'Two lanes blocked; traffic signal outage affecting intersection.',
      timeline: [
        { text: 'Coordinator reviewed and set priority to HIGH', time: '09:04 AM' },
        { text: 'Report received from Forest Hills sector', time: '08:55 AM' },
      ],
    },
    {
      id: 'OSNY-4083',
      title: 'Subway Stairwell Flooding — Grand Concourse',
      category: 'Flooding / Storm',
      borough: 'The Bronx',
      address: 'Concourse Village, The Bronx',
      priority: 'moderate',
      stageIndex: 0, // Reported
      etaMinutes: null,
      distanceMiles: 'Pending triage',
      reporter: 'Elena Ortiz (Google OAuth)',
      reportedAgo: '24 mins ago',
      assignedTeamId: null,
      x: 374,
      y: 78,
      notes: 'Standing water accumulating near B/D train access.',
      timeline: [{ text: 'Incident logged by citizen reporter', time: '08:50 AM' }],
    },
    {
      id: 'OSNY-4077',
      title: 'Downed Utility Line — Victory Blvd',
      category: 'Power / Grid Failure',
      borough: 'Staten Island',
      address: 'Castleton Corners, Staten Island',
      priority: 'low',
      stageIndex: 4, // Resolved
      etaMinutes: 0,
      distanceMiles: 'Completed',
      reporter: 'Chris Nolan (Google OAuth)',
      reportedAgo: '1 hr ago',
      assignedTeamId: null,
      x: 112,
      y: 302,
      notes: 'ConEd & Rapid Response cleared line and restored traffic.',
      timeline: [
        { text: 'Incident verified RESOLVED & closed by Command', time: '08:42 AM' },
        { text: 'Responder arrived on scene & secured perimeter', time: '08:25 AM' },
        { text: 'Report submitted and prioritized', time: '08:11 AM' },
      ],
    },
  ];

  const SIMULATED_SEVERE_SPOTS = [
    {
      title: 'Bridge Deck Multi-Vehicle Pileup — Brooklyn Bridge',
      category: 'Transit / Traffic',
      borough: 'Manhattan',
      address: 'Brooklyn Bridge Approach, Lower Manhattan',
      notes: 'Multiple injuries suspected; emergency lane blocked westbound.',
      x: 248,
      y: 222,
    },
    {
      title: 'Chemical Smoke Plume — Astoria Industrial Corridor',
      category: 'HazMat / Gas Leak',
      borough: 'Queens',
      address: '20th Ave & Steinway St, Queens',
      notes: 'Thermal sensor spike & strong chemical odor spreading east.',
      x: 356,
      y: 146,
    },
    {
      title: 'High-Rise Elevator & Power Failure — Harlem 125th St',
      category: 'Power / Grid Failure',
      borough: 'Manhattan',
      address: 'W 125th St & Lenox Ave, Manhattan',
      notes: 'Backup generator fault affecting 18-story residential building.',
      x: 244,
      y: 88,
    },
  ];

  // Application Session & UI State
  const state = {
    selectedIncidentId: 'OSNY-4092',
    filter: 'all',
    workspaceRole: 'reporter',
    authMode: 'signin', // 'signin' | 'register'
    modalRole: 'reporter', // 'reporter' | 'coordinator' | 'responder'
    currentUser: null, // { name, email, role, strategy }
    severeSpotCursor: 0,
    autoSevereTriggered: false,
  };

  // DOM Helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function formatNowTime() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function nextIncidentId() {
    const maxNum = incidents.reduce((max, item) => {
      const n = parseInt(item.id.replace('OSNY-', ''), 10);
      return Number.isNaN(n) ? max : Math.max(max, n);
    }, 4092);
    return `OSNY-${maxNum + 1}`;
  }

  function getSelectedIncident() {
    return incidents.find((i) => i.id === state.selectedIncidentId) || incidents[0];
  }

  function getTeamById(id) {
    return teams.find((t) => t.id === id) || null;
  }

  // =========================================================
  // Notifications & Severe Spot Flash
  // =========================================================

  function pushToast({ title, body, variant = 'info' }) {
    const container = $('#toast-container');
    const el = document.createElement('div');
    el.className = `toast-item ${variant === 'severe' ? 'toast-severe' : variant === 'success' ? 'toast-success' : ''}`;
    el.innerHTML = `
      <div class="toast-title">
        <span>${title}</span>
        <span class="mono-small">${formatNowTime()}</span>
      </div>
      <div class="toast-body">${body}</div>
    `;
    container.prepend(el);

    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(16px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 5500);
  }

  function flashSevereBanner(incident) {
    const banner = $('#severe-flash-banner');
    $('#severe-flash-text').textContent = `${incident.id}: ${incident.title} (${incident.borough}) — Immediate triage required.`;
    banner.dataset.incidentId = incident.id;
    banner.classList.remove('hidden');

    pushToast({
      title: `🚨 SEVERE SPOT DETECTED (${incident.id})`,
      body: `${incident.title} • ${incident.borough}`,
      variant: 'severe',
    });
  }

  function triggerSimulatedSevereSpot() {
    const template = SIMULATED_SEVERE_SPOTS[state.severeSpotCursor % SIMULATED_SEVERE_SPOTS.length];
    state.severeSpotCursor += 1;

    const newInc = {
      id: nextIncidentId(),
      title: template.title,
      category: template.category,
      borough: template.borough,
      address: template.address,
      priority: 'critical',
      stageIndex: 0,
      etaMinutes: null,
      distanceMiles: 'Awaiting dispatch',
      reporter: 'Automated Sensor / Citizen Feed',
      reportedAgo: 'Just now',
      assignedTeamId: null,
      x: template.x,
      y: template.y,
      notes: template.notes,
      timeline: [{ text: 'Severe hotspot detected & broadcast via Socket.IO', time: formatNowTime() }],
    };

    incidents.unshift(newInc);
    state.selectedIncidentId = newInc.id;
    renderAll();
    flashSevereBanner(newInc);
  }

  // =========================================================
  // Rendering: KPIs, Queue, Delivery Tracker, Map, Teams, Desks
  // =========================================================

  function renderKPIs() {
    const activeCount = incidents.filter((i) => i.stageIndex < 4).length;
    const severeCount = incidents.filter((i) => i.priority === 'critical' && i.stageIndex < 4).length;
    const availableTeams = teams.filter((t) => t.status === 'Available').length;

    $('#kpi-active').textContent = String(activeCount);
    $('#kpi-severe').textContent = String(severeCount);
    $('#kpi-teams').textContent = `${availableTeams} / ${teams.length}`;
    $('#usa-severe-count').textContent = `${severeCount} Active`;
    $('#teams-available-badge').textContent = `${availableTeams} Free`;
  }

  function renderIncidentList() {
    const container = $('#incident-list');
    const filtered = incidents.filter((inc) => {
      if (state.filter === 'critical') return inc.priority === 'critical' && inc.stageIndex < 4;
      if (state.filter === 'active') return inc.stageIndex < 4;
      if (state.filter === 'resolved') return inc.stageIndex === 4;
      return true;
    });

    $('#incident-count-badge').textContent = String(filtered.length);

    if (filtered.length === 0) {
      container.innerHTML = `<p class="muted-text">No incidents match this filter.</p>`;
      return;
    }

    container.innerHTML = filtered
      .map(
        (inc) => `
      <button type="button" class="incident-card ${inc.id === state.selectedIncidentId ? 'selected' : ''}" data-select-incident="${inc.id}">
        <div class="inc-card-top">
          <span class="mono-id">${inc.id}</span>
          <span class="priority-badge priority-${inc.priority}">${inc.priority}</span>
        </div>
        <div class="inc-card-title">${inc.title}</div>
        <div class="inc-card-meta">
          <span>${inc.borough}</span>
          <span>${STAGES[inc.stageIndex]}</span>
        </div>
      </button>
    `
      )
      .join('');
  }

  function renderDeliveryTracker() {
    const inc = getSelectedIncident();
    if (!inc) return;

    $('#track-id').textContent = `#${inc.id}`;
    const pBadge = $('#track-priority-badge');
    pBadge.textContent = inc.priority.toUpperCase();
    pBadge.className = `priority-badge priority-${inc.priority}`;

    $('#track-category-badge').textContent = inc.category;
    $('#track-title').textContent = inc.title;
    $('#track-location').textContent = `${inc.address} • Reported by ${inc.reporter} • ${inc.reportedAgo}`;

    // ETA box (Delivery-app style)
    const etaLabel = $('#eta-status-label');
    const etaVal = $('#track-eta');
    const etaSub = $('#track-distance');

    if (inc.stageIndex === 4) {
      etaLabel.textContent = 'STATUS';
      etaVal.textContent = 'Resolved';
      etaSub.textContent = 'Incident verified closed';
    } else if (inc.stageIndex === 3) {
      etaLabel.textContent = 'RESPONSE STATUS';
      etaVal.textContent = 'On Scene';
      etaSub.textContent = 'Mitigation underway';
    } else if (inc.stageIndex === 2) {
      etaLabel.textContent = 'ESTIMATED ARRIVAL';
      etaVal.textContent = `${inc.etaMinutes || 4} min`;
      etaSub.textContent = `${inc.distanceMiles || '0.9 mi away'}`;
    } else {
      etaLabel.textContent = 'DISPATCH QUEUE';
      etaVal.textContent = STAGES[inc.stageIndex];
      etaSub.textContent = 'Awaiting unit assignment';
    }

    // 5-Step Progress Fill & Dots
    const percentMap = [12, 34, 58, 80, 100];
    $('#stepper-fill').style.width = `${percentMap[inc.stageIndex]}%`;

    $$('#stepper-stages .stage-item').forEach((el, idx) => {
      el.classList.remove('done', 'active');
      if (idx < inc.stageIndex) el.classList.add('done');
      else if (idx === inc.stageIndex) el.classList.add('active');
    });

    // Assigned Responder Card
    const team = getTeamById(inc.assignedTeamId);
    const unitNameEl = $('#track-unit-name');
    const unitStatusEl = $('#track-unit-status');
    const unitMetaEl = $('#track-unit-meta');
    const actionsEl = $('#tracker-role-actions');

    if (team) {
      unitNameEl.textContent = team.name;
      unitStatusEl.textContent = inc.stageIndex === 4 ? 'Completed' : team.status;
      unitStatusEl.className = `unit-status-chip ${
        team.status === 'En Route'
          ? 'status-enroute'
          : team.status === 'On Scene'
          ? 'status-onscene'
          : 'status-available'
      }`;
      unitMetaEl.textContent = `Lead: ${team.lead} • ${team.specialty} • ${team.sector} Sector`;
    } else {
      unitNameEl.textContent = 'No Responder Assigned Yet';
      unitStatusEl.textContent = inc.stageIndex === 4 ? 'Closed' : 'Pending Dispatch';
      unitStatusEl.className = 'unit-status-chip status-unassigned';
      unitMetaEl.textContent = 'Coordinator can allocate an available unit from the Response Teams fleet.';
    }

    // Quick Tracker Actions
    const btns = [];
    if (inc.stageIndex < 4) {
      if (!team) {
        const freeTeam = teams.find((t) => t.status === 'Available');
        if (freeTeam) {
          btns.push(
            `<button type="button" class="btn btn-primary btn-xs" data-quick-assign="${inc.id}" data-team="${freeTeam.id}">Dispatch ${freeTeam.id}</button>`
          );
        }
      }
      if (inc.stageIndex === 0) {
        btns.push(`<button type="button" class="btn btn-ghost btn-xs" data-advance-inc="${inc.id}">Prioritize</button>`);
      } else if (inc.stageIndex === 2) {
        btns.push(`<button type="button" class="btn btn-primary btn-xs" data-advance-inc="${inc.id}">Arrive On Scene</button>`);
      } else if (inc.stageIndex === 3) {
        btns.push(`<button type="button" class="btn btn-success btn-xs" data-advance-inc="${inc.id}">Mark Resolved</button>`);
      }
    }
    actionsEl.innerHTML = btns.join('');

    // Reporter summary box
    const repSummary = $('#reporter-tracking-summary');
    if (repSummary) {
      repSummary.textContent = `#${inc.id} — ${STAGES[inc.stageIndex]}${
        inc.etaMinutes && inc.stageIndex === 2 ? ` (${inc.etaMinutes} min ETA)` : ''
      }`;
    }

    // Timeline list
    $('#track-timeline').innerHTML = inc.timeline
      .map(
        (ev) => `
      <li class="timeline-item">
        <span>${ev.text}</span>
        <span class="timeline-time">${ev.time}</span>
      </li>
    `
      )
      .join('');
  }

  function renderNYCMap() {
    const routeLayer = $('#nyc-route-layer');
    const unitsLayer = $('#nyc-units-layer');
    const incLayer = $('#nyc-incidents-layer');

    const selected = getSelectedIncident();
    const assignedTeam = selected ? getTeamById(selected.assignedTeamId) : null;

    // 1. Dispatch Route Line
    if (selected && assignedTeam && selected.stageIndex < 4) {
      routeLayer.innerHTML = `
        <line x1="${assignedTeam.x}" y1="${assignedTeam.y}" x2="${selected.x}" y2="${selected.y}" class="map-route-line" />
      `;
    } else {
      routeLayer.innerHTML = '';
    }

    // 2. Response Teams Pins
    unitsLayer.innerHTML = teams
      .map((t) => {
        const fill = t.status === 'Available' ? '#10b981' : '#3b82f6';
        return `
        <g transform="translate(${t.x}, ${t.y})">
          <circle r="7" fill="${fill}" stroke="#ffffff" stroke-width="1.5" />
          <text y="-11" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="JetBrains Mono, monospace">${t.id}</text>
        </g>
      `;
      })
      .join('');

    // 3. Incident Pins
    incLayer.innerHTML = incidents
      .map((inc) => {
        const isSelected = inc.id === state.selectedIncidentId;
        const color =
          inc.stageIndex === 4
            ? '#10b981'
            : inc.priority === 'critical'
            ? '#ef4444'
            : inc.priority === 'high'
            ? '#f59e0b'
            : '#3b82f6';

        return `
        <g class="map-pin-group" data-select-incident="${inc.id}" transform="translate(${inc.x}, ${inc.y})">
          ${
            inc.priority === 'critical' && inc.stageIndex < 4
              ? `<circle r="18" fill="rgba(239,68,68,0.22)" stroke="#ef4444" stroke-width="1" />`
              : ''
          }
          ${isSelected ? `<circle r="13" fill="none" stroke="#ffffff" stroke-width="2" />` : ''}
          <circle r="7" fill="${color}" stroke="#060b14" stroke-width="2" />
          <title>${inc.id}: ${inc.title} (${inc.priority.toUpperCase()})</title>
        </g>
      `;
      })
      .join('');
  }

  function renderTeamsPanel() {
    const selected = getSelectedIncident();
    const container = $('#teams-list');

    container.innerHTML = teams
      .map((team) => {
        const chipClass =
          team.status === 'Available'
            ? 'status-available'
            : team.status === 'En Route'
            ? 'status-enroute'
            : 'status-onscene';

        const canAssign = team.status === 'Available' && selected && selected.stageIndex < 4;
        return `
        <div class="team-card">
          <div class="team-card-top">
            <span class="team-name">${team.name}</span>
            <span class="unit-status-chip ${chipClass}">${team.status}</span>
          </div>
          <div class="team-meta">${team.specialty} • ${team.sector}</div>
          <div class="team-meta">Lead: ${team.lead}</div>
          ${
            team.assignedIncidentId
              ? `<div class="team-meta">Assigned: <strong>#${team.assignedIncidentId}</strong></div>`
              : ''
          }
          ${
            canAssign
              ? `<button type="button" class="btn btn-primary btn-xs" data-quick-assign="${selected.id}" data-team="${team.id}">Assign to #${selected.id}</button>`
              : ''
          }
        </div>
      `;
      })
      .join('');
  }

  function renderCoordinatorDesk() {
    const tbody = $('#coordinator-table-body');
    const availableTeams = teams.filter((t) => t.status === 'Available');

    tbody.innerHTML = incidents
      .map((inc) => {
        const currentTeam = getTeamById(inc.assignedTeamId);
        const options = [
          `<option value="">${currentTeam ? `${currentTeam.name} (Assigned)` : '-- Select Free Team --'}</option>`,
          ...availableTeams.map((t) => `<option value="${t.id}">${t.name} (${t.sector})</option>`),
        ].join('');

        return `
        <tr>
          <td class="mono-id">${inc.id}</td>
          <td>
            <strong>${inc.title}</strong><br />
            <span class="muted-text">${inc.borough} • ${inc.category}</span>
          </td>
          <td>
            <select class="inline-select" data-coord-priority="${inc.id}" ${inc.stageIndex === 4 ? 'disabled' : ''}>
              <option value="critical" ${inc.priority === 'critical' ? 'selected' : ''}>Critical</option>
              <option value="high" ${inc.priority === 'high' ? 'selected' : ''}>High</option>
              <option value="moderate" ${inc.priority === 'moderate' ? 'selected' : ''}>Moderate</option>
              <option value="low" ${inc.priority === 'low' ? 'selected' : ''}>Low</option>
            </select>
          </td>
          <td><span class="pill-info">${STAGES[inc.stageIndex]}</span></td>
          <td>
            <select class="inline-select" data-coord-team="${inc.id}" ${inc.stageIndex === 4 ? 'disabled' : ''}>
              ${options}
            </select>
          </td>
          <td>
            <button type="button" class="btn btn-ghost btn-xs" data-select-incident="${inc.id}">Track</button>
          </td>
        </tr>
      `;
      })
      .join('');
  }

  function renderResponderDesk() {
    const grid = $('#responder-cards-grid');
    const assigned = incidents.filter((i) => i.assignedTeamId && i.stageIndex < 4);

    if (assigned.length === 0) {
      grid.innerHTML = `<p class="muted-text">No active dispatched incidents right now. Assign a team from the Coordinator Desk or Tracker.</p>`;
      return;
    }

    grid.innerHTML = assigned
      .map((inc) => {
        const team = getTeamById(inc.assignedTeamId);
        return `
        <div class="responder-task-card">
          <div class="inc-card-top">
            <span class="mono-id">#${inc.id}</span>
            <span class="priority-badge priority-${inc.priority}">${inc.priority}</span>
          </div>
          <h4>${inc.title}</h4>
          <p class="muted-text">${inc.address} • Assigned: <strong>${team ? team.name : 'Unit'}</strong></p>
          <p class="muted-text">Stage: <strong>${STAGES[inc.stageIndex]}</strong></p>
          <div class="unit-quick-actions">
            ${
              inc.stageIndex === 2
                ? `<button type="button" class="btn btn-primary btn-xs" data-advance-inc="${inc.id}">Confirm On Scene</button>`
                : ''
            }
            ${
              inc.stageIndex === 3
                ? `<button type="button" class="btn btn-success btn-xs" data-advance-inc="${inc.id}">Complete &amp; Resolve</button>`
                : ''
            }
            <button type="button" class="btn btn-ghost btn-xs" data-select-incident="${inc.id}">Open Live Map</button>
          </div>
        </div>
      `;
      })
      .join('');
  }

  function renderAnalytics() {
    const total = incidents.length || 1;
    const priorityCounts = {
      critical: incidents.filter((i) => i.priority === 'critical').length,
      high: incidents.filter((i) => i.priority === 'high').length,
      moderate: incidents.filter((i) => i.priority === 'moderate').length,
      low: incidents.filter((i) => i.priority === 'low').length,
    };

    const priorityMeta = [
      { key: 'critical', label: 'Critical (Severe)', color: '#ef4444' },
      { key: 'high', label: 'High', color: '#f59e0b' },
      { key: 'moderate', label: 'Moderate', color: '#3b82f6' },
      { key: 'low', label: 'Low', color: '#94a3b8' },
    ];

    $('#priority-bars').innerHTML = priorityMeta
      .map((m) => {
        const count = priorityCounts[m.key];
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

    const boroughs = ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island'];
    $('#borough-bars').innerHTML = boroughs
      .map((b) => {
        const count = incidents.filter((i) => i.borough === b).length;
        const pct = Math.round((count / total) * 100);
        return `
        <div>
          <div class="bar-row-top">
            <span>${b}</span>
            <strong>${count}</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%; background:#06b6d4;"></div>
          </div>
        </div>
      `;
      })
      .join('');
  }

  function renderWorkspaceTabs() {
    $$('.role-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.workspaceRole === state.workspaceRole);
    });
    $$('.desk-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `desk-${state.workspaceRole}`);
    });

    const noticeText = $('#workspace-notice-text');
    const noticeCta = $('#workspace-signin-cta');
    if (state.currentUser) {
      noticeText.innerHTML = `Signed in as <strong>${state.currentUser.name}</strong> (${state.currentUser.role.toUpperCase()} via ${state.currentUser.strategy}). Viewing <strong>${state.workspaceRole}</strong> desk.`;
      noticeCta.classList.add('hidden');
    } else {
      noticeText.innerHTML = `Previewing <strong>${state.workspaceRole}</strong> desk. Sign in via Passport.js (upper right) to authenticate role session.`;
      noticeCta.dataset.role = state.workspaceRole;
      noticeCta.classList.remove('hidden');
    }
  }

  function renderAuthHeader() {
    if (state.currentUser) {
      $('#auth-logged-out').classList.add('hidden');
      $('#auth-logged-in').classList.remove('hidden');
      $('#user-display-name').textContent = state.currentUser.name;
      $('#user-auth-method').textContent = state.currentUser.strategy;
      const pill = $('#user-role-pill');
      pill.textContent = state.currentUser.role;
      pill.className = `role-pill role-${state.currentUser.role}`;
    } else {
      $('#auth-logged-out').classList.remove('hidden');
      $('#auth-logged-in').classList.add('hidden');
    }
  }

  function renderAll() {
    renderKPIs();
    renderIncidentList();
    renderDeliveryTracker();
    renderNYCMap();
    renderTeamsPanel();
    renderCoordinatorDesk();
    renderResponderDesk();
    renderAnalytics();
    renderWorkspaceTabs();
    renderAuthHeader();
  }

  // =========================================================
  // Domain Actions: Assign Team, Advance Stage, Priority
  // =========================================================

  function assignTeamToIncident(incidentId, teamId) {
    const inc = incidents.find((i) => i.id === incidentId);
    const team = getTeamById(teamId);
    if (!inc || !team) return;

    // Free previously assigned team if any
    if (inc.assignedTeamId && inc.assignedTeamId !== teamId) {
      const prev = getTeamById(inc.assignedTeamId);
      if (prev) {
        prev.status = 'Available';
        prev.assignedIncidentId = null;
      }
    }

    inc.assignedTeamId = team.id;
    inc.stageIndex = Math.max(inc.stageIndex, 2); // Dispatched
    inc.etaMinutes = Math.floor(Math.random() * 5) + 3;
    inc.distanceMiles = `${(inc.etaMinutes * 0.25).toFixed(1)} mi away`;
    team.status = 'En Route';
    team.assignedIncidentId = inc.id;

    inc.timeline.unshift({
      text: `${team.name} dispatched (${inc.etaMinutes} min ETA)`,
      time: formatNowTime(),
    });

    pushToast({
      title: `Unit Dispatched to #${inc.id}`,
      body: `${team.name} is now En Route to ${inc.borough}.`,
      variant: 'success',
    });

    renderAll();
  }

  function advanceIncidentStage(incidentId) {
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || inc.stageIndex >= 4) return;

    inc.stageIndex += 1;
    const team = getTeamById(inc.assignedTeamId);

    if (inc.stageIndex === 1) {
      inc.timeline.unshift({ text: `Coordinator prioritized incident as ${inc.priority.toUpperCase()}`, time: formatNowTime() });
    } else if (inc.stageIndex === 2) {
      inc.etaMinutes = inc.etaMinutes || 4;
      inc.distanceMiles = '1.0 mi away';
      inc.timeline.unshift({ text: `Response team dispatched`, time: formatNowTime() });
    } else if (inc.stageIndex === 3) {
      inc.etaMinutes = 0;
      inc.distanceMiles = 'On location';
      if (team) {
        team.status = 'On Scene';
        team.x = inc.x - 10;
        team.y = inc.y + 8;
      }
      inc.timeline.unshift({ text: `${team ? team.name : 'Responder'} arrived On Scene`, time: formatNowTime() });
      pushToast({
        title: `Responder On Scene (#${inc.id})`,
        body: `${team ? team.name : 'Unit'} has arrived at ${inc.address}.`,
      });
    } else if (inc.stageIndex === 4) {
      inc.etaMinutes = 0;
      inc.distanceMiles = 'Completed';
      if (team) {
        team.status = 'Available';
        team.assignedIncidentId = null;
      }
      inc.timeline.unshift({ text: `Incident marked RESOLVED and verified closed`, time: formatNowTime() });
      pushToast({
        title: `Incident Resolved (#${inc.id})`,
        body: `${inc.title} has been resolved and response unit is now free.`,
        variant: 'success',
      });
    }

    renderAll();
  }

  // =========================================================
  // Auth Modal Controller (Passport.js Strategies)
  // =========================================================

  function updateAuthModalView() {
    $('#tab-signin').classList.toggle('active', state.authMode === 'signin');
    $('#tab-register').classList.toggle('active', state.authMode === 'register');

    $('#auth-modal-title').textContent =
      state.authMode === 'register'
        ? 'Register on Operation: Save New York'
        : 'Sign In to Operation: Save New York';

    $$('.role-select-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.authRole === state.modalRole);
    });

    const isReporter = state.modalRole === 'reporter';
    $('#auth-reporter-panel').classList.toggle('hidden', !isReporter);
    $('#auth-privileged-panel').classList.toggle('hidden', isReporter);

    $('#reporter-name-group').classList.toggle('hidden', state.authMode !== 'register');
    $('#reporter-submit-btn').textContent =
      state.authMode === 'register' ? 'Register as Reporter' : 'Sign In as Reporter';

    if (!isReporter) {
      if (state.modalRole === 'coordinator') {
        $('#local-email').value = 'coord.nyc@osny.gov';
        $('#local-password').value = 'command2026';
      } else {
        $('#local-email').value = 'alpha4.resp@osny.gov';
        $('#local-password').value = 'responder2026';
      }
      $('#local-submit-btn').textContent = `Sign In as ${
        state.modalRole.charAt(0).toUpperCase() + state.modalRole.slice(1)
      } (Passport Local)`;
    }
  }

  function openAuthModal(mode = 'signin', role = 'reporter') {
    state.authMode = mode;
    state.modalRole = role;
    updateAuthModalView();
    $('#auth-modal').classList.remove('hidden');
  }

  function closeAuthModal() {
    $('#auth-modal').classList.add('hidden');
  }

  function completeSignIn(user) {
    state.currentUser = user;
    state.workspaceRole = user.role;
    closeAuthModal();
    renderAll();

    pushToast({
      title: `Authenticated (${user.role.toUpperCase()})`,
      body: `Signed in as ${user.name} via ${user.strategy}.`,
      variant: 'success',
    });
  }

  // =========================================================
  // Event Listeners
  // =========================================================

  function bindEvents() {
    // Mobile nav toggle
    $('#mobile-menu-btn').addEventListener('click', () => {
      const nav = $('#main-nav');
      const expanded = nav.classList.toggle('open');
      $('#mobile-menu-btn').setAttribute('aria-expanded', String(expanded));
    });

    // Auth modal triggers
    $('#open-signin-btn').addEventListener('click', () => openAuthModal('signin', 'reporter'));
    $('#open-register-btn').addEventListener('click', () => openAuthModal('register', 'reporter'));
    $('#close-auth-modal').addEventListener('click', closeAuthModal);
    $('#auth-modal').addEventListener('click', (e) => {
      if (e.target.id === 'auth-modal') closeAuthModal();
    });

    $$('[data-open-auth]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openAuthModal(btn.dataset.openAuth || 'signin', btn.dataset.role || 'reporter');
      });
    });

    $('#tab-signin').addEventListener('click', () => {
      state.authMode = 'signin';
      updateAuthModalView();
    });
    $('#tab-register').addEventListener('click', () => {
      state.authMode = 'register';
      updateAuthModalView();
    });

    $$('.role-select-card').forEach((card) => {
      card.addEventListener('click', () => {
        state.modalRole = card.dataset.authRole;
        updateAuthModalView();
      });
    });

    // Google OAuth 2.0 Reporter Sign-In
    $('#google-oauth-btn').addEventListener('click', () => {
      completeSignIn({
        name: 'Jordan Mercer',
        email: 'jordan.mercer@gmail.com',
        role: 'reporter',
        strategy: 'Passport Google OAuth 2.0',
      });
    });

    // Reporter Email Sign-In / Register
    $('#reporter-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = $('#rep-name').value.trim();
      const email = $('#rep-email').value.trim();
      completeSignIn({
        name: nameInput || email.split('@')[0],
        email,
        role: 'reporter',
        strategy: 'Passport Local (Reporter)',
      });
    });

    // Coordinator / Responder Passport Local Auth
    $('#fill-coord-btn').addEventListener('click', () => {
      state.modalRole = 'coordinator';
      updateAuthModalView();
    });
    $('#fill-resp-btn').addEventListener('click', () => {
      state.modalRole = 'responder';
      updateAuthModalView();
    });

    $('#local-auth-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const email = $('#local-email').value.trim();
      const isCoord = state.modalRole === 'coordinator';
      completeSignIn({
        name: isCoord ? 'Cmdr. Sarah Chen' : 'Capt. Elena Vance',
        email,
        role: state.modalRole,
        strategy: 'Passport Local Strategy',
      });
    });

    $('#signout-btn').addEventListener('click', () => {
      state.currentUser = null;
      renderAll();
      pushToast({ title: 'Session Ended', body: 'Express-session cleared. Signed out cleanly.' });
    });

    // Hero & Banner Actions
    $('#hero-report-btn').addEventListener('click', () => {
      state.workspaceRole = 'reporter';
      renderWorkspaceTabs();
      $('#role-workspace').scrollIntoView({ behavior: 'smooth' });
      $('#inc-title').focus();
    });

    $('#simulate-severe-btn').addEventListener('click', triggerSimulatedSevereSpot);
    $('#coord-broadcast-btn').addEventListener('click', triggerSimulatedSevereSpot);

    $('#severe-track-btn').addEventListener('click', () => {
      const targetId = $('#severe-flash-banner').dataset.incidentId;
      if (targetId) state.selectedIncidentId = targetId;
      renderAll();
      $('#tracker-section').scrollIntoView({ behavior: 'smooth' });
    });

    $('#severe-dismiss-btn').addEventListener('click', () => {
      $('#severe-flash-banner').classList.add('hidden');
    });

    // Incident Filter Pills
    $$('#incident-filters .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#incident-filters .filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        state.filter = pill.dataset.filter;
        renderIncidentList();
      });
    });

    // Workspace Role Tabs
    $$('.role-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.workspaceRole = tab.dataset.workspaceRole;
        renderWorkspaceTabs();
      });
    });

    // Reporter New Incident Submission
    $('#report-incident-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('#inc-title').value.trim();
      const category = $('#inc-category').value;
      const borough = $('#inc-borough').value;
      const address = $('#inc-address').value.trim();
      const priority = $('#inc-severity').value;
      const notes = $('#inc-notes').value.trim();

      const base = BOROUGH_COORDS[borough] || { x: 240, y: 160 };
      const jitterX = Math.floor(Math.random() * 28) - 14;
      const jitterY = Math.floor(Math.random() * 28) - 14;

      const created = {
        id: nextIncidentId(),
        title,
        category,
        borough,
        address: `${address}, ${borough}`,
        priority,
        stageIndex: 0,
        etaMinutes: null,
        distanceMiles: 'Pending coordinator review',
        reporter: state.currentUser ? `${state.currentUser.name} (${state.currentUser.strategy})` : 'Citizen Reporter',
        reportedAgo: 'Just now',
        assignedTeamId: null,
        x: base.x + jitterX,
        y: base.y + jitterY,
        notes,
        timeline: [{ text: 'Incident submitted & queued for Coordinator review', time: formatNowTime() }],
      };

      incidents.unshift(created);
      state.selectedIncidentId = created.id;
      e.target.reset();
      renderAll();

      if (priority === 'critical') {
        flashSevereBanner(created);
      } else {
        pushToast({
          title: `Report Submitted (#${created.id})`,
          body: `Live tracker initialized for ${created.borough}.`,
          variant: 'success',
        });
      }

      $('#tracker-section').scrollIntoView({ behavior: 'smooth' });
    });

    // Delegated clicks for incident selection, quick assign, stage advance
    document.addEventListener('click', (e) => {
      const incBtn = e.target.closest('[data-select-incident]');
      if (incBtn) {
        state.selectedIncidentId = incBtn.dataset.selectIncident;
        renderAll();
        return;
      }

      const assignBtn = e.target.closest('[data-quick-assign]');
      if (assignBtn) {
        assignTeamToIncident(assignBtn.dataset.quickAssign, assignBtn.dataset.team);
        return;
      }

      const advBtn = e.target.closest('[data-advance-inc]');
      if (advBtn) {
        advanceIncidentStage(advBtn.dataset.advanceInc);
      }
    });

    // Delegated changes for Coordinator inline priority & team dropdowns
    document.addEventListener('change', (e) => {
      const prioSelect = e.target.closest('[data-coord-priority]');
      if (prioSelect) {
        const inc = incidents.find((i) => i.id === prioSelect.dataset.coordPriority);
        if (!inc) return;
        inc.priority = prioSelect.value;
        inc.stageIndex = Math.max(inc.stageIndex, 1);
        inc.timeline.unshift({
          text: `Coordinator updated priority to ${inc.priority.toUpperCase()}`,
          time: formatNowTime(),
        });
        renderAll();
        if (inc.priority === 'critical' && inc.stageIndex < 4) {
          flashSevereBanner(inc);
        }
        return;
      }

      const teamSelect = e.target.closest('[data-coord-team]');
      if (teamSelect && teamSelect.value) {
        assignTeamToIncident(teamSelect.dataset.coordTeam, teamSelect.value);
      }
    });
  }

  // =========================================================
  // Live Telemetry Simulation Loop (ETA countdown + Severe Spot Demo)
  // =========================================================

  function startTelemetryLoop() {
    // Tick ETA for En Route units every 8 seconds so delivery tracker feels alive
    setInterval(() => {
      let changed = false;
      incidents.forEach((inc) => {
        if (inc.stageIndex === 2 && typeof inc.etaMinutes === 'number' && inc.etaMinutes > 1) {
          inc.etaMinutes -= 1;
          inc.distanceMiles = `${(inc.etaMinutes * 0.25).toFixed(1)} mi away`;
          const team = getTeamById(inc.assignedTeamId);
          if (team) {
            team.x = Math.round(team.x + (inc.x - team.x) * 0.3);
            team.y = Math.round(team.y + (inc.y - team.y) * 0.3);
          }
          changed = true;
        }
      });
      if (changed) {
        renderDeliveryTracker();
        renderNYCMap();
      }
    }, 8000);

    // Trigger an automatic severe spot notification flash 5s after load for demo visibility
    setTimeout(() => {
      if (!state.autoSevereTriggered) {
        state.autoSevereTriggered = true;
        const criticalInc = incidents.find((i) => i.priority === 'critical' && i.stageIndex < 4);
        if (criticalInc) {
          flashSevereBanner(criticalInc);
        }
      }
    }, 4500);
  }

  // Initialize
  bindEvents();
  renderAll();
  startTelemetryLoop();
})();
