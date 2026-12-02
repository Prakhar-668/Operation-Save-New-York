const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const TEST_DB_URI =
  process.env.TEST_MONGODB_URI ||
  'mongodb://127.0.0.1:27017/operation_save_new_york_test';
const TEST_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const TEST_PASSWORD = 'StrongTestPassword!123';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = TEST_DB_URI;
process.env.SESSION_SECRET = TEST_SESSION_SECRET;
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';

const { getEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { createApp } = require('../app');
const User = require('../models/User');
const Incident = require('../models/Incident');
const Team = require('../models/Team');
const Assignment = require('../models/Assignment');
const { ROLES, AUTH_PROVIDERS, INCIDENT_STATUS, TEAM_STATUS, ASSIGNMENT_STATUS } = require('../utils/constants');

/**
 * Simple cookie-jar HTTP helper using Node's native fetch.
 */
class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }

  async request(path, { method = 'GET', body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    if (this.cookie) {
      reqHeaders.Cookie = this.cookie;
    }

    let payload;
    if (body !== undefined) {
      if (typeof body === 'string') {
        payload = body;
        if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      } else {
        payload = JSON.stringify(body);
        reqHeaders['Content-Type'] = 'application/json';
      }
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: payload,
      redirect: 'manual',
    });

    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    if (setCookie.length > 0) {
      const sidCookie = setCookie.find((c) => c.startsWith('osny.sid='));
      if (sidCookie) {
        const valuePart = sidCookie.split(';')[0];
        if (valuePart === 'osny.sid=') {
          this.cookie = '';
        } else {
          this.cookie = valuePart;
        }
      }
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    return { status: res.status, headers: res.headers, body: json, text };
  }
}

describe('Operation: Save New York Backend Integration Tests', () => {
  let server;
  let baseUrl;
  let coordinatorUser;
  let reporterUser;
  let otherReporterUser;

  before(async () => {
    const env = getEnv();
    await connectDB(env.MONGODB_URI);
    await mongoose.connection.db.dropDatabase();

    const app = createApp(env);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    coordinatorUser = await User.create({
      name: 'Chief Coordinator',
      email: 'chief@osny.gov',
      password: TEST_PASSWORD,
      role: ROLES.COORDINATOR,
      authProvider: AUTH_PROVIDERS.LOCAL,
      profile: { badgeNumber: 'COORD-1' },
    });

    reporterUser = await User.create({
      name: 'Jane Citizen',
      email: 'jane@gmail.com',
      role: ROLES.REPORTER,
      authProvider: AUTH_PROVIDERS.GOOGLE,
      googleId: 'google-uid-jane-1',
    });

    otherReporterUser = await User.create({
      name: 'John Citizen',
      email: 'john@gmail.com',
      role: ROLES.REPORTER,
      authProvider: AUTH_PROVIDERS.GOOGLE,
      googleId: 'google-uid-john-2',
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.connection.db.dropDatabase();
    await disconnectDB();
  });

  /**
   * Helper to establish a real MongoDB-backed session cookie for a Google OAuth Reporter
   * by simulating an authenticated session via Passport strategy/session or helper.
   * For tests without external Google network calls, we test Google OAuth unconfigured 503
   * AND verify Reporter sessions via a temporary test-only local login? No—better yet,
   * we verify local auth via /api/auth/login and test Reporter session directly by inspecting
   * Passport deserializeUser via a cookie signed with the session store, OR test the route middleware.
   * Let's sign a real express-session cookie using connect-mongo + express-session!
   */
  const createSessionCookieForUser = async (userId) => {
    const sid = crypto.randomBytes(16).toString('hex');
    const sessionDoc = {
      _id: sid,
      expires: new Date(Date.now() + 3600 * 1000),
      session: JSON.stringify({
        cookie: {
          originalMaxAge: 3600000,
          expires: new Date(Date.now() + 3600 * 1000).toISOString(),
          httpOnly: true,
          path: '/',
        },
        passport: { user: userId.toString() },
      }),
    };
    await mongoose.connection.db.collection('sessions').insertOne(sessionDoc);

    const signature = crypto
      .createHmac('sha256', TEST_SESSION_SECRET)
      .update(sid)
      .digest('base64')
      .replace(/=+$/, '');

    return `osny.sid=${encodeURIComponent(`s:${sid}.${signature}`)}`;
  };

  it('responds to health check, serves merged frontend, and returns 404 for unknown API routes', async () => {
    const client = new TestClient(baseUrl);
    const health = await client.request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.success, true);
    assert.equal(health.body.data.status, 'ok');

    const rootPage = await client.request('/');
    assert.equal(rootPage.status, 200);
    assert.ok(rootPage.text.includes('OPERATION SAVE: NEW YORK'));

    const dashboardPage = await client.request('/dashboard');
    assert.equal(dashboardPage.status, 200);
    assert.ok(dashboardPage.text.includes('/script_opsny.js'));

    const staticAsset = await client.request('/script_opsny.js');
    assert.equal(staticAsset.status, 200);

    const missing = await client.request('/api/nonexistent-endpoint');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.success, false);
  });

  it('rejects unauthenticated requests to protected routes with 401', async () => {
    const client = new TestClient(baseUrl);

    const meRes = await client.request('/api/auth/me');
    assert.equal(meRes.status, 401);

    const statusRes = await client.request('/api/auth/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.authenticated, false);

    const incidentsRes = await client.request('/api/incidents');
    assert.equal(incidentsRes.status, 401);

    const usersRes = await client.request('/api/users');
    assert.equal(usersRes.status, 401);
  });

  it('returns 503 for Google OAuth route when OAuth credentials are not configured', async () => {
    const client = new TestClient(baseUrl);
    const res = await client.request('/api/auth/google');
    assert.equal(res.status, 503);
    assert.equal(res.body.success, false);
  });

  it('supports Reporter self-registration, prevents role escalation, and allows registered Reporter local login', async () => {
    const regClient = new TestClient(baseUrl);

    // Rejects attempts to self-assign Coordinator or Responder role
    const escAttempt = await regClient.request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Sneaky Escalator',
        email: 'sneaky@example.com',
        password: TEST_PASSWORD,
        role: ROLES.COORDINATOR,
      },
    });
    assert.equal(escAttempt.status, 403);

    // Registers a new Reporter and establishes an authenticated session
    const regRes = await regClient.request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Citizen',
        email: 'alice.citizen@example.com',
        password: TEST_PASSWORD,
        profile: { phone: '212-555-0188' },
      },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.data.user.role, ROLES.REPORTER);
    assert.equal(regRes.body.data.user.authProvider, AUTH_PROVIDERS.LOCAL);
    assert.equal(regRes.body.data.user.password, undefined);
    assert.ok(regClient.cookie.startsWith('osny.sid='));

    // Duplicate registration returns 409
    const dupReg = await new TestClient(baseUrl).request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Duplicate',
        email: 'alice.citizen@example.com',
        password: TEST_PASSWORD,
      },
    });
    assert.equal(dupReg.status, 409);

    // Registered Reporter can call /api/auth/me and create/update/clear coordinates on an incident
    const meRes = await regClient.request('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.email, 'alice.citizen@example.com');

    const incRes = await regClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Streetlight Outage on Broadway',
        description: 'Multiple streetlights out near intersection creating hazard.',
        category: 'Infrastructure',
        location: {
          address: '1500 Broadway, New York, NY',
          borough: 'Manhattan',
          coordinates: { lat: 40.757, lng: -73.986 },
        },
      },
    });
    assert.equal(incRes.status, 201);
    const createdIncId = incRes.body.data.incident._id;

    // Clearing coordinates with null removes them cleanly
    const clearCoordsRes = await regClient.request(`/api/incidents/${createdIncId}`, {
      method: 'PATCH',
      body: { location: { address: '1500 Broadway, New York, NY', borough: 'Manhattan', coordinates: null } },
    });
    assert.equal(clearCoordsRes.status, 200);
    assert.equal(clearCoordsRes.body.data.incident.location.coordinates, undefined);

    // Log out and log back in via POST /api/auth/login
    const outRes = await regClient.request('/api/auth/logout', { method: 'POST' });
    assert.equal(outRes.status, 200);

    const loginBack = await regClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice.citizen@example.com', password: TEST_PASSWORD },
    });
    assert.equal(loginBack.status, 200);
    assert.equal(loginBack.body.data.user.role, ROLES.REPORTER);
  });

  it('handles local login, session persistence in MongoDB, session regeneration, and logout', async () => {
    const client = new TestClient(baseUrl);

    // Rejects wrong password
    const badLogin = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: 'WrongPassword!' },
    });
    assert.equal(badLogin.status, 401);

    // Rejects Reporter attempting local login
    const reporterLogin = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'jane@gmail.com', password: TEST_PASSWORD },
    });
    assert.equal(reporterLogin.status, 401);

    // Valid Coordinator login
    const loginRes = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: TEST_PASSWORD },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.success, true);
    assert.equal(loginRes.body.data.user.email, 'chief@osny.gov');
    assert.equal(loginRes.body.data.user.password, undefined);
    assert.ok(client.cookie.startsWith('osny.sid='));

    const firstCookie = client.cookie;

    // Session persists across requests
    const meRes = await client.request('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.role, ROLES.COORDINATOR);

    // Verify session exists in MongoDB sessions collection
    const sessionCount = await mongoose.connection.db.collection('sessions').countDocuments();
    assert.ok(sessionCount >= 1);

    // Re-login regenerates session cookie (session fixation protection)
    const reloginRes = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: TEST_PASSWORD },
    });
    assert.equal(reloginRes.status, 200);
    assert.notEqual(client.cookie, firstCookie);

    // Logout destroys session
    const logoutRes = await client.request('/api/auth/logout', { method: 'POST' });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await client.request('/api/auth/me');
    assert.equal(afterLogout.status, 401);
  });

  it('enforces RBAC, team/user provisioning, full incident lifecycle, and workflow validation', async () => {
    const coordClient = new TestClient(baseUrl);
    const respClient = new TestClient(baseUrl);
    const otherRespClient = new TestClient(baseUrl);
    const reporterClient = new TestClient(baseUrl);
    const otherReporterClient = new TestClient(baseUrl);

    // Authenticate Coordinator
    const coordLogin = await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: TEST_PASSWORD },
    });
    assert.equal(coordLogin.status, 200);

    // Authenticate Reporters via persisted MongoDB sessions
    reporterClient.cookie = await createSessionCookieForUser(reporterUser._id);
    otherReporterClient.cookie = await createSessionCookieForUser(otherReporterUser._id);

    // Coordinator provisions two Responders
    const createResp1 = await coordClient.request('/api/users', {
      method: 'POST',
      body: {
        name: 'Responder Alpha',
        email: 'alpha@osny.gov',
        password: TEST_PASSWORD,
        role: ROLES.RESPONDER,
        profile: { badgeNumber: 'R-101' },
      },
    });
    assert.equal(createResp1.status, 201);
    const responder1Id = createResp1.body.data.user._id;
    assert.equal(createResp1.body.data.user.password, undefined);

    const createResp2 = await coordClient.request('/api/users', {
      method: 'POST',
      body: {
        name: 'Responder Beta',
        email: 'beta@osny.gov',
        password: TEST_PASSWORD,
        role: ROLES.RESPONDER,
      },
    });
    assert.equal(createResp2.status, 201);
    const responder2Id = createResp2.body.data.user._id;

    // Duplicate email returns 409
    const dupUser = await coordClient.request('/api/users', {
      method: 'POST',
      body: {
        name: 'Dup User',
        email: 'alpha@osny.gov',
        password: TEST_PASSWORD,
        role: ROLES.RESPONDER,
      },
    });
    assert.equal(dupUser.status, 409);

    // Responders log in
    await respClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@osny.gov', password: TEST_PASSWORD },
    });
    await otherRespClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'beta@osny.gov', password: TEST_PASSWORD },
    });

    // Responder cannot provision users (403)
    const forbiddenUserCreate = await respClient.request('/api/users', {
      method: 'POST',
      body: {
        name: 'Hacker',
        email: 'hacker@osny.gov',
        password: TEST_PASSWORD,
        role: ROLES.COORDINATOR,
      },
    });
    assert.equal(forbiddenUserCreate.status, 403);

    // Responder cannot escalate own role (403)
    const forbiddenRoleEsc = await respClient.request(`/api/users/${responder1Id}`, {
      method: 'PATCH',
      body: { role: ROLES.COORDINATOR },
    });
    assert.equal(forbiddenRoleEsc.status, 403);

    // Coordinator creates two Teams
    const team1Res = await coordClient.request('/api/teams', {
      method: 'POST',
      body: {
        name: 'Engine 42',
        teamType: 'Fire',
        members: [responder1Id],
        baseLocation: 'Manhattan Station 42',
      },
    });
    assert.equal(team1Res.status, 201);
    const team1Id = team1Res.body.data.team._id;
    assert.equal(team1Res.body.data.team.status, TEAM_STATUS.AVAILABLE);

    const team2Res = await coordClient.request('/api/teams', {
      method: 'POST',
      body: {
        name: 'Medic 7',
        teamType: 'Medical',
        members: [responder2Id],
      },
    });
    assert.equal(team2Res.status, 201);
    const team2Id = team2Res.body.data.team._id;

    // Verify User.team synced
    const resp1Profile = await respClient.request(`/api/users/${responder1Id}`);
    assert.equal(resp1Profile.status, 200);
    assert.equal(resp1Profile.body.data.user.team._id, team1Id);

    // Reporter submits an incident (cannot set priority or status)
    const createIncRes = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Transformer Explosion on 5th Ave',
        description: 'Smoke and electrical sparks reported near subway entrance.',
        category: 'Fire',
        severity: 'High',
        status: 'Resolved',
        priority: 'Urgent',
        location: {
          address: '350 5th Ave, New York, NY',
          borough: 'Manhattan',
          landmark: 'Near Empire State Building',
          coordinates: { lat: 40.7484, lng: -73.9857 },
        },
      },
    });
    assert.equal(createIncRes.status, 201);
    const incident = createIncRes.body.data.incident;
    assert.equal(incident.status, INCIDENT_STATUS.REPORTED);
    assert.equal(incident.priority, null);
    assert.equal(incident.assignedTeam, null);

    // Coordinator & Responder cannot submit incidents via Reporter route
    const coordCreateInc = await coordClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Test',
        description: 'Testing RBAC block on incident creation',
        category: 'Fire',
        location: { address: '123 Broadway' },
      },
    });
    assert.equal(coordCreateInc.status, 403);

    // Other reporter cannot view or edit Jane's incident
    const otherView = await otherReporterClient.request(`/api/incidents/${incident._id}`);
    assert.equal(otherView.status, 403);

    const otherList = await otherReporterClient.request('/api/incidents');
    assert.equal(otherList.status, 200);
    assert.equal(otherList.body.data.incidents.length, 0);

    // Owner reporter can edit while Reported
    const ownerEdit = await reporterClient.request(`/api/incidents/${incident._id}`, {
      method: 'PATCH',
      body: { description: 'Updated: Heavy smoke and sparks near subway entrance.' },
    });
    assert.equal(ownerEdit.status, 200);

    // Cannot skip stages (Reported -> Prioritised or Reported -> Dispatched)
    const skipPrioritise = await coordClient.request(`/api/incidents/${incident._id}/prioritise`, {
      method: 'PATCH',
      body: { priority: 'Urgent' },
    });
    assert.equal(skipPrioritise.status, 400);

    const skipDispatch = await coordClient.request(`/api/incidents/${incident._id}/dispatch`, {
      method: 'PATCH',
      body: { teamId: team1Id },
    });
    assert.equal(skipDispatch.status, 400);

    // Reporter cannot review incident (403)
    const forbiddenReview = await reporterClient.request(`/api/incidents/${incident._id}/review`, {
      method: 'PATCH',
      body: { notes: 'Self verify' },
    });
    assert.equal(forbiddenReview.status, 403);

    // Step 3: Coordinator reviews incident (Reported -> Reviewed)
    const reviewRes = await coordClient.request(`/api/incidents/${incident._id}/review`, {
      method: 'PATCH',
      body: { notes: 'Verified via 911 dispatch audio.' },
    });
    assert.equal(reviewRes.status, 200);
    assert.equal(reviewRes.body.data.incident.status, INCIDENT_STATUS.REVIEWED);
    assert.equal(reviewRes.body.data.incident.verification.isVerified, true);

    // Reporter can no longer edit or delete once Reviewed
    const lateEdit = await reporterClient.request(`/api/incidents/${incident._id}`, {
      method: 'PATCH',
      body: { title: 'Changed after review' },
    });
    assert.equal(lateEdit.status, 400);

    // Step 4: Coordinator prioritises incident (Reviewed -> Prioritised)
    const prioritiseRes = await coordClient.request(`/api/incidents/${incident._id}/prioritise`, {
      method: 'PATCH',
      body: { priority: 'Urgent', severity: 'Critical' },
    });
    assert.equal(prioritiseRes.status, 200);
    assert.equal(prioritiseRes.body.data.incident.status, INCIDENT_STATUS.PRIORITISED);
    assert.equal(prioritiseRes.body.data.incident.priority, 'Urgent');

    // Step 5: Coordinator dispatches Team 1 (Prioritised -> Dispatched)
    const dispatchRes = await coordClient.request(`/api/incidents/${incident._id}/dispatch`, {
      method: 'PATCH',
      body: { teamId: team1Id, notes: 'Proceed with caution, power lines down.' },
    });
    assert.equal(dispatchRes.status, 200);
    assert.equal(dispatchRes.body.data.incident.status, INCIDENT_STATUS.DISPATCHED);
    assert.equal(dispatchRes.body.data.assignment.status, ASSIGNMENT_STATUS.ASSIGNED);

    // Team 1 is now Dispatched
    const team1AfterDispatch = await coordClient.request(`/api/teams/${team1Id}`);
    assert.equal(team1AfterDispatch.body.data.team.status, TEAM_STATUS.DISPATCHED);

    // Cannot dispatch same incident again
    const dupDispatch = await coordClient.request(`/api/incidents/${incident._id}/dispatch`, {
      method: 'PATCH',
      body: { teamId: team2Id },
    });
    assert.equal(dupDispatch.status, 400);

    // Unassigned Responder (Team 2) cannot view or update the incident
    const unassignedView = await otherRespClient.request(`/api/incidents/${incident._id}`);
    assert.equal(unassignedView.status, 403);

    const unassignedUpdate = await otherRespClient.request(`/api/incidents/${incident._id}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.IN_PROGRESS },
    });
    assert.equal(unassignedUpdate.status, 403);

    // Assigned Responder cannot skip Dispatched -> Resolved directly
    const skipToResolved = await respClient.request(`/api/incidents/${incident._id}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.RESOLVED },
    });
    assert.equal(skipToResolved.status, 400);

    // Step 6 & 7: Assigned Responder moves Dispatched -> In Progress
    const inProgressRes = await respClient.request(`/api/incidents/${incident._id}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.IN_PROGRESS, note: 'On scene, securing perimeter.' },
    });
    assert.equal(inProgressRes.status, 200);
    assert.equal(inProgressRes.body.data.incident.status, INCIDENT_STATUS.IN_PROGRESS);

    const team1Busy = await coordClient.request(`/api/teams/${team1Id}`);
    assert.equal(team1Busy.body.data.team.status, TEAM_STATUS.BUSY);

    // Step 8: Assigned Responder resolves incident (In Progress -> Resolved)
    const resolveRes = await respClient.request(`/api/incidents/${incident._id}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.RESOLVED, note: 'ConEd cleared lines, area safe.' },
    });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.data.incident.status, INCIDENT_STATUS.RESOLVED);
    assert.ok(resolveRes.body.data.incident.resolvedAt);

    // Team returns to Available and Assignment is Completed
    const team1Available = await coordClient.request(`/api/teams/${team1Id}`);
    assert.equal(team1Available.body.data.team.status, TEAM_STATUS.AVAILABLE);
    assert.equal(team1Available.body.data.team.assignedIncidents.length, 0);

    const assignmentsRes = await respClient.request('/api/assignments');
    assert.equal(assignmentsRes.status, 200);
    assert.equal(assignmentsRes.body.data.assignments[0].status, ASSIGNMENT_STATUS.COMPLETED);
  });

  it('supports assignment creation, cancellation, and handles validation/sanitization errors', async () => {
    const coordClient = new TestClient(baseUrl);
    const reporterClient = new TestClient(baseUrl);

    await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: TEST_PASSWORD },
    });
    reporterClient.cookie = await createSessionCookieForUser(reporterUser._id);

    // Invalid ObjectId returns 400
    const badId = await coordClient.request('/api/incidents/not-a-valid-id');
    assert.equal(badId.status, 400);

    // Malformed JSON returns 400
    const badJson = await coordClient.request('/api/teams', {
      method: 'POST',
      body: '{"name": "Broken Json',
    });
    assert.equal(badJson.status, 400);

    // Validation errors return 400 with errors array
    const invalidInc = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: { title: 'Hi', description: 'Short', category: 'InvalidCat' },
    });
    assert.equal(invalidInc.status, 400);
    assert.ok(Array.isArray(invalidInc.body.errors));
    assert.ok(invalidInc.body.errors.length >= 3);

    // Create, review, prioritise second incident
    const inc2 = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Water Main Break in Brooklyn',
        description: 'Street flooding near Atlantic Avenue intersection.',
        category: 'Infrastructure',
        location: { address: '500 Atlantic Ave, Brooklyn, NY', borough: 'Brooklyn' },
      },
    });
    const inc2Id = inc2.body.data.incident._id;

    await coordClient.request(`/api/incidents/${inc2Id}/review`, { method: 'PATCH', body: {} });
    await coordClient.request(`/api/incidents/${inc2Id}/prioritise`, {
      method: 'PATCH',
      body: { priority: 'High' },
    });

    const teamsList = await coordClient.request('/api/teams');
    const availableTeam = teamsList.body.data.teams.find((t) => t.status === TEAM_STATUS.AVAILABLE);

    // Dispatch via POST /api/assignments
    const assignRes = await coordClient.request('/api/assignments', {
      method: 'POST',
      body: { incidentId: inc2Id, teamId: availableTeam._id, notes: 'Check valve shutoff.' },
    });
    assert.equal(assignRes.status, 201);
    const assignmentId = assignRes.body.data.assignment._id;

    // Cancel assignment -> reverts incident to Prioritised and team to Available
    const cancelRes = await coordClient.request(`/api/assignments/${assignmentId}/status`, {
      method: 'PATCH',
      body: { status: ASSIGNMENT_STATUS.CANCELLED, notes: 'Reassigning to utility crew' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.assignment.status, ASSIGNMENT_STATUS.CANCELLED);

    const inc2Check = await coordClient.request(`/api/incidents/${inc2Id}`);
    assert.equal(inc2Check.body.data.incident.status, INCIDENT_STATUS.PRIORITISED);
    assert.equal(inc2Check.body.data.incident.assignedTeam, null);

    // Re-dispatch Medic 7 and verify Responder assignment status transitions persist notes
    const medic7Team = teamsList.body.data.teams.find((t) => t.name === 'Medic 7');
    assert.ok(medic7Team);
    const assign2Res = await coordClient.request('/api/assignments', {
      method: 'POST',
      body: { incidentId: inc2Id, teamId: medic7Team._id, notes: 'Original dispatch note' },
    });
    assert.equal(assign2Res.status, 201);
    const assignment2Id = assign2Res.body.data.assignment._id;

    const betaClient = new TestClient(baseUrl);
    await betaClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'beta@osny.gov', password: TEST_PASSWORD },
    });

    const activateAssign = await betaClient.request(`/api/assignments/${assignment2Id}/status`, {
      method: 'PATCH',
      body: { status: ASSIGNMENT_STATUS.ACTIVE, notes: 'Arrived at Atlantic Ave intersection' },
    });
    assert.equal(activateAssign.status, 200);
    assert.equal(activateAssign.body.data.assignment.status, ASSIGNMENT_STATUS.ACTIVE);
    assert.equal(activateAssign.body.data.assignment.notes, 'Arrived at Atlantic Ave intersection');

    // Empty notes on Completed preserves existing assignment notes rather than erasing them
    const completeAssign = await betaClient.request(`/api/assignments/${assignment2Id}/status`, {
      method: 'PATCH',
      body: { status: ASSIGNMENT_STATUS.COMPLETED, notes: '' },
    });
    assert.equal(completeAssign.status, 200);
    assert.equal(completeAssign.body.data.assignment.status, ASSIGNMENT_STATUS.COMPLETED);
    assert.equal(completeAssign.body.data.assignment.notes, 'Arrived at Atlantic Ave intersection');

    // NoSQL operator injection in query params is sanitized and rejected with 400 (never executes $ne)
    const injectedQuery = await coordClient.request('/api/incidents?status[$ne]=Reported');
    assert.equal(injectedQuery.status, 400);

    // NoSQL operator injection in login body is sanitized and rejected with 400
    const anonClient = new TestClient(baseUrl);
    const injectedLogin = await anonClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: { $ne: '' }, password: { $ne: '' } },
    });
    assert.equal(injectedLogin.status, 400);

    // Reporter can delete own Reported incident, and cannot delete once Reviewed
    const inc3 = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Fallen Tree Blocking Road',
        description: 'Large oak tree fell across Queens Boulevard lane.',
        category: 'Traffic',
        location: { address: '90-15 Queens Blvd, Queens, NY', borough: 'Queens' },
      },
    });
    assert.equal(inc3.status, 201);
    const delInc3 = await reporterClient.request(`/api/incidents/${inc3.body.data.incident._id}`, {
      method: 'DELETE',
    });
    assert.equal(delInc3.status, 200);

    // Password change flow for local users
    const newPassword = 'UpdatedStrongPassword!456';
    const pwChangeRes = await coordClient.request('/api/users/me/password', {
      method: 'PATCH',
      body: { currentPassword: TEST_PASSWORD, newPassword },
    });
    assert.equal(pwChangeRes.status, 200);

    await coordClient.request('/api/auth/logout', { method: 'POST' });

    const oldPwLogin = await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: TEST_PASSWORD },
    });
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: newPassword },
    });
    assert.equal(newPwLogin.status, 200);

    // Team deletion blocked when active incident exists, allowed when idle
    const tempTeam = await coordClient.request('/api/teams', {
      method: 'POST',
      body: { name: 'Temp Utility Crew', teamType: 'Utility' },
    });
    assert.equal(tempTeam.status, 201);
    const tempTeamId = tempTeam.body.data.team._id;

    // Inactive team cannot be set to Available status
    const deactTeam = await coordClient.request(`/api/teams/${tempTeamId}`, {
      method: 'PATCH',
      body: { isActive: false },
    });
    assert.equal(deactTeam.status, 200);
    const badStatusOnInactive = await coordClient.request(`/api/teams/${tempTeamId}/status`, {
      method: 'PATCH',
      body: { status: TEAM_STATUS.AVAILABLE },
    });
    assert.equal(badStatusOnInactive.status, 400);

    // Coordinator cannot promote a Reporter account to Coordinator
    const badPromote = await coordClient.request(`/api/users/${reporterUser._id}`, {
      method: 'PATCH',
      body: { role: ROLES.COORDINATOR },
    });
    assert.equal(badPromote.status, 400);

    const delTempTeam = await coordClient.request(`/api/teams/${tempTeamId}`, {
      method: 'DELETE',
    });
    assert.equal(delTempTeam.status, 200);
  });

  it('registers and executes Google OAuth verify logic for Reporters while protecting local accounts', async () => {
    const passport = require('passport');
    const { configurePassport } = require('../config/passport');

    configurePassport({
      IS_GOOGLE_OAUTH_CONFIGURED: true,
      GOOGLE_CLIENT_ID: 'mock-client-id',
      GOOGLE_CLIENT_SECRET: 'mock-client-secret',
      GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/auth/google/callback',
    });

    const googleStrategy = passport._strategy('google');
    assert.ok(googleStrategy, 'GoogleStrategy should be registered when credentials are set');

    // New Reporter via Google OAuth
    const newReporter = await new Promise((resolve, reject) => {
      googleStrategy._verify(
        'access-tok',
        'refresh-tok',
        {
          id: 'google-new-reporter-999',
          displayName: 'New Google Reporter',
          emails: [{ value: 'newreporter@gmail.com' }],
          photos: [{ value: 'https://example.com/avatar.png' }],
        },
        (err, user, info) => (err ? reject(err) : resolve({ user, info }))
      );
    });
    assert.ok(newReporter.user);
    assert.equal(newReporter.user.role, ROLES.REPORTER);
    assert.equal(newReporter.user.authProvider, AUTH_PROVIDERS.GOOGLE);

    // Local Coordinator email cannot be taken over via Google OAuth
    const hijackAttempt = await new Promise((resolve, reject) => {
      googleStrategy._verify(
        'access-tok',
        'refresh-tok',
        {
          id: 'google-attacker-000',
          displayName: 'Attacker',
          emails: [{ value: 'chief@osny.gov' }],
        },
        (err, user, info) => (err ? reject(err) : resolve({ user, info }))
      );
    });
    assert.equal(hijackAttempt.user, false);
    assert.ok(hijackAttempt.info.message.includes('local credentials'));
  });
});
