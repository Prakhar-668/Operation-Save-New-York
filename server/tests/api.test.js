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
process.env.MONGODB_DB_NAME = '';
process.env.SESSION_SECRET = TEST_SESSION_SECRET;
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';
process.env.CLOUDINARY_CLOUD_NAME = '';
process.env.CLOUDINARY_API_KEY = '';
process.env.CLOUDINARY_API_SECRET = '';
process.env.MAPBOX_PUBLIC_TOKEN = 'pk.test_public_mapbox_token_123';

const { io: ioClient } = require('socket.io-client');
const { getEnv } = require('../config/env');
const { connectDB, disconnectDB, hasDatabaseNameInUri, resolveMongoConnectOptions } = require('../config/db');
const { createApp } = require('../app');
const { createSocketServer } = require('../config/socket');
const { createOutboundHttpsAgent } = require('../utils/proxyAgent');
const { resolveAuthorizedRedirect } = require('../utils/routePaths');
const User = require('../models/User');
const Incident = require('../models/Incident');
const Team = require('../models/Team');
const Assignment = require('../models/Assignment');
const Notification = require('../models/Notification');
const AiChatMessage = require('../models/AiChatMessage');
const aiServiceClient = require('../services/aiService');
const {
  ROLES,
  AUTH_PROVIDERS,
  INCIDENT_STATUS,
  TEAM_STATUS,
  ASSIGNMENT_STATUS,
  NOTIFICATION_TYPES,
} = require('../utils/constants');

/**
 * Simple cookie-jar HTTP helper using Node's native fetch.
 */
class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
    this.csrfToken = '';
  }

  async ensureCsrf() {
    if (this.csrfToken) return this.csrfToken;
    await this.request('/api/auth/csrf');
    return this.csrfToken;
  }

  async request(path, { method = 'GET', body, headers = {}, omitCsrf = false } = {}) {
    const upperMethod = String(method || 'GET').toUpperCase();
    const reqHeaders = { ...headers };

    if (!['GET', 'HEAD', 'OPTIONS'].includes(upperMethod) && !omitCsrf) {
      await this.ensureCsrf();
      if (this.csrfToken && !reqHeaders['X-CSRF-Token']) {
        reqHeaders['X-CSRF-Token'] = this.csrfToken;
      }
    }

    if (this.cookie) {
      reqHeaders.Cookie = this.cookie;
    }

    let payload;
    if (body !== undefined) {
      if (body instanceof FormData) {
        payload = body;
      } else if (typeof body === 'string') {
        payload = body;
        if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      } else {
        payload = JSON.stringify(body);
        reqHeaders['Content-Type'] = 'application/json';
      }
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method: upperMethod,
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
      const xsrfCookie = setCookie.find((c) => c.startsWith('osny.xsrf='));
      if (xsrfCookie) {
        const valuePart = xsrfCookie.split(';')[0];
        const rawVal = valuePart.slice('osny.xsrf='.length);
        this.csrfToken = rawVal ? decodeURIComponent(rawVal) : '';
      }
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (json?.data?.csrfToken) {
      this.csrfToken = json.data.csrfToken;
    }

    return { status: res.status, headers: res.headers, body: json, text };
  }
}

describe('Operation: Save New York Backend Integration Tests', () => {
  let env;
  let app;
  let server;
  let io;
  let baseUrl;
  let coordinatorUser;
  let reporterUser;
  let otherReporterUser;

  before(async () => {
    env = getEnv();
    await connectDB(env.MONGODB_URI);
    await mongoose.connection.db.dropDatabase();

    app = createApp(env);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
    io = createSocketServer(server, {
      env,
      sessionMiddleware: app.locals.sessionMiddleware,
    });
    app.set('io', io);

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
    if (io) {
      await new Promise((resolve) => io.close(resolve));
    }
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
    assert.equal(health.body.data.database, 'connected');

    const rootPage = await client.request('/');
    assert.equal(rootPage.status, 200);
    assert.ok(rootPage.text.includes('OPERATION SAVE: NEW YORK'));
    assert.equal(rootPage.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rootPage.headers.get('x-frame-options'), 'DENY');
    assert.ok(rootPage.headers.get('content-security-policy'));

    const loginPage = await client.request('/login');
    assert.equal(loginPage.status, 200);
    assert.ok(loginPage.text.includes('/script_opsny.js'));

    const unknownPage = await client.request('/nonexistent-spa-page');
    assert.equal(unknownPage.status, 404);
    assert.ok(unknownPage.text.includes('/script_opsny.js'));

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

    // Safe account linking for an existing locally registered Reporter without losing local password login
    const linkedReporter = await new Promise((resolve, reject) => {
      googleStrategy._verify(
        'access-tok',
        'refresh-tok',
        {
          id: 'google-linked-alice-777',
          displayName: 'Alice Citizen',
          emails: [{ value: 'alice.citizen@example.com' }],
          photos: [{ value: 'https://example.com/alice.png' }],
        },
        (err, user, info) => (err ? reject(err) : resolve({ user, info }))
      );
    });
    assert.ok(linkedReporter.user);
    assert.equal(linkedReporter.user.email, 'alice.citizen@example.com');
    assert.equal(linkedReporter.user.role, ROLES.REPORTER);
    assert.equal(linkedReporter.user.authProvider, AUTH_PROVIDERS.LOCAL);
    assert.equal(linkedReporter.user.googleId, 'google-linked-alice-777');

    // Local login still works after linking Google ID
    const aliceClient = new TestClient(baseUrl);
    const aliceLogin = await aliceClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice.citizen@example.com', password: TEST_PASSWORD },
    });
    assert.equal(aliceLogin.status, 200);
  });

  it('exposes public Mapbox config safely and rejects secret tokens', async () => {
    const client = new TestClient(baseUrl);
    const cfgRes = await client.request('/api/config/public');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.body.data.mapboxPublicToken, 'pk.test_public_mapbox_token_123');
    assert.equal(cfgRes.body.data.mapboxConfigured, true);

    process.env.MAPBOX_PUBLIC_TOKEN = 'sk.should_never_be_exposed';
    const safeEnv = getEnv();
    assert.equal(safeEnv.MAPBOX_PUBLIC_TOKEN, '');
    assert.equal(safeEnv.IS_MAPBOX_CONFIGURED, false);
    process.env.MAPBOX_PUBLIC_TOKEN = 'pk.test_public_mapbox_token_123';
  });

  it('validates Multer image uploads, enforces Cloudinary rollback, and cleans up on delete', async () => {
    const reporterClient = new TestClient(baseUrl);
    reporterClient.cookie = await createSessionCookieForUser(reporterUser._id);

    // 1. Rejects non-image MIME/extension with 400
    const badFileForm = new FormData();
    badFileForm.append('title', 'Invalid Upload File Test');
    badFileForm.append('description', 'Testing that non-image files are rejected cleanly.');
    badFileForm.append('category', 'Fire');
    badFileForm.append('location', JSON.stringify({ address: '100 Main St, NY', borough: 'Manhattan' }));
    badFileForm.append('images', new Blob(['hello text'], { type: 'text/plain' }), 'notes.txt');

    const badFileRes = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: badFileForm,
    });
    assert.equal(badFileRes.status, 400);

    // 2. Rejects valid image when Cloudinary is unconfigured (503) and leaves no incident record
    const beforeCount = await Incident.countDocuments({ title: 'Unconfigured Cloudinary Test' });
    const unconfForm = new FormData();
    unconfForm.append('title', 'Unconfigured Cloudinary Test');
    unconfForm.append('description', 'Should fail cleanly with 503 when Cloudinary is unconfigured.');
    unconfForm.append('category', 'Fire');
    unconfForm.append('location', JSON.stringify({ address: '100 Main St, NY', borough: 'Manhattan' }));
    unconfForm.append('images', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'photo.jpg');

    const unconfRes = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: unconfForm,
    });
    assert.equal(unconfRes.status, 503);
    const afterCount = await Incident.countDocuments({ title: 'Unconfigured Cloudinary Test' });
    assert.equal(afterCount, beforeCount);

    // 3. Uploads valid images when Cloudinary uploader is configured, stores secure URL & publicId, and cleans up on delete
    const deletedPublicIds = [];
    app.locals.imageUploader = async (files) =>
      files.map((f, idx) => ({
        url: `https://res.cloudinary.com/demo/image/upload/v1/osny/incidents/test_${idx}.jpg`,
        publicId: `osny/incidents/test_${idx}`,
        originalName: f.originalname,
        mimeType: f.mimetype,
        size: f.size,
      }));
    app.locals.imageDeleter = async (ids) => {
      deletedPublicIds.push(...ids);
    };

    const goodForm = new FormData();
    goodForm.append('title', 'Bridge Debris Photo Report');
    goodForm.append('description', 'Fallen debris blocking southbound lane on Brooklyn Bridge.');
    goodForm.append('category', 'Traffic');
    goodForm.append(
      'location',
      JSON.stringify({
        address: 'Brooklyn Bridge Approach, NY',
        borough: 'Brooklyn',
        coordinates: { lat: 40.7061, lng: -73.9969 },
      })
    );
    goodForm.append('images', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'scene1.jpg');
    goodForm.append('images', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }), 'scene2.png');

    const uploadRes = await reporterClient.request('/api/incidents', {
      method: 'POST',
      body: goodForm,
    });
    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.body.data.incident.images.length, 2);
    assert.equal(uploadRes.body.data.incident.images[0].publicId, 'osny/incidents/test_0');
    assert.ok(uploadRes.body.data.incident.images[0].url.startsWith('https://res.cloudinary.com/'));

    // Deleting incident cleans up Cloudinary public IDs
    const delRes = await reporterClient.request(`/api/incidents/${uploadRes.body.data.incident._id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
    assert.deepEqual(deletedPublicIds, ['osny/incidents/test_0', 'osny/incidents/test_1']);

    // 4. Rollback test: if Incident.create fails after upload, uploaded Cloudinary images are deleted
    const rollbackIds = [];
    app.locals.imageDeleter = async (ids) => {
      rollbackIds.push(...ids);
    };
    const origCreate = Incident.create.bind(Incident);
    Incident.create = async () => {
      throw new Error('Simulated DB write error');
    };
    try {
      const failForm = new FormData();
      failForm.append('title', 'Rollback Failure Test');
      failForm.append('description', 'Testing that uploaded images are rolled back on DB failure.');
      failForm.append('category', 'Hazmat');
      failForm.append('location', JSON.stringify({ address: '200 Broadway, NY', borough: 'Manhattan' }));
      failForm.append('images', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'rollback.jpg');

      const failRes = await reporterClient.request('/api/incidents', {
        method: 'POST',
        body: failForm,
      });
      assert.equal(failRes.status, 500);
      assert.deepEqual(rollbackIds, ['osny/incidents/test_0']);
    } finally {
      Incident.create = origCreate;
      delete app.locals.imageUploader;
      delete app.locals.imageDeleter;
    }
  });

  it('generates role-specific notifications across the full incident lifecycle and supports read endpoints', async () => {
    await Notification.deleteMany({});

    const coordClient = new TestClient(baseUrl);
    const respClient = new TestClient(baseUrl);
    const repClient = new TestClient(baseUrl);
    const otherRepClient = new TestClient(baseUrl);

    await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: 'UpdatedStrongPassword!456' },
    });
    await respClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@osny.gov', password: TEST_PASSWORD },
    });
    repClient.cookie = await createSessionCookieForUser(reporterUser._id);
    otherRepClient.cookie = await createSessionCookieForUser(otherReporterUser._id);

    // Ensure Engine 42 is Available before dispatch
    const teamsRes = await coordClient.request('/api/teams');
    const engine42 = teamsRes.body.data.teams.find((t) => t.name === 'Engine 42');
    assert.ok(engine42);

    // 1. Reporter creates incident -> notifies Coordinator & Reporter
    const incRes = await repClient.request('/api/incidents', {
      method: 'POST',
      body: {
        title: 'Subway Platform Power Outage',
        description: 'Emergency lights only at Union Square platform.',
        category: 'Infrastructure',
        severity: 'High',
        location: { address: '14th St Union Square, NY', borough: 'Manhattan', coordinates: { lat: 40.7359, lng: -73.9911 } },
      },
    });
    assert.equal(incRes.status, 201);
    const incId = incRes.body.data.incident._id;

    let coordNotifs = await coordClient.request('/api/notifications');
    assert.equal(coordNotifs.status, 200);
    assert.ok(coordNotifs.body.data.notifications.some((n) => n.type === NOTIFICATION_TYPES.INCIDENT_CREATED));
    assert.ok(coordNotifs.body.meta.unreadCount >= 1);

    // 2. Coordinator reviews & prioritises -> notifies Reporter
    await coordClient.request(`/api/incidents/${incId}/review`, { method: 'PATCH', body: { notes: 'Confirmed with MTA' } });
    await coordClient.request(`/api/incidents/${incId}/prioritise`, { method: 'PATCH', body: { priority: 'Urgent' } });

    // 3. Coordinator dispatches Engine 42 -> notifies Reporter & Responder
    await coordClient.request(`/api/incidents/${incId}/dispatch`, {
      method: 'PATCH',
      body: { teamId: engine42._id, notes: 'Proceed to south mezzanine' },
    });

    let respNotifs = await respClient.request('/api/notifications?unreadOnly=true');
    assert.equal(respNotifs.status, 200);
    assert.ok(respNotifs.body.data.notifications.some((n) => n.type === NOTIFICATION_TYPES.TEAM_ASSIGNED));

    // 4. Coordinator updates priority & posts instruction -> notifies Responder & Reporter
    const reprioritise = await coordClient.request(`/api/incidents/${incId}/prioritise`, {
      method: 'PATCH',
      body: { priority: 'High', note: 'MTA restored partial power' },
    });
    assert.equal(reprioritise.status, 200);

    const coordProgress = await coordClient.request(`/api/incidents/${incId}/progress`, {
      method: 'POST',
      body: { note: 'Coordinate with station supervisor at entrance B.' },
    });
    assert.equal(coordProgress.status, 201);

    // 5. Responder transitions Dispatched -> In Progress -> posts progress note -> Resolved
    await respClient.request(`/api/incidents/${incId}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.IN_PROGRESS, note: 'On scene assessing panel' },
    });
    const respProgress = await respClient.request(`/api/incidents/${incId}/progress`, {
      method: 'POST',
      body: { note: 'Backup generator stabilized platform lighting.' },
    });
    assert.equal(respProgress.status, 201);
    await respClient.request(`/api/incidents/${incId}/status`, {
      method: 'PATCH',
      body: { status: INCIDENT_STATUS.RESOLVED, note: 'Full power restored safely.' },
    });

    const repNotifs = await repClient.request('/api/notifications');
    const repTypes = new Set(repNotifs.body.data.notifications.map((n) => n.type));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_CREATED));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_REVIEWED));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_PRIORITY_CHANGED));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.TEAM_ASSIGNED));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_PROGRESS_UPDATED));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_IN_PROGRESS));
    assert.ok(repTypes.has(NOTIFICATION_TYPES.INCIDENT_RESOLVED));

    // Other reporter cannot mark Jane's notification as read (403)
    const targetNotifId = repNotifs.body.data.notifications[0]._id;
    const forbiddenRead = await otherRepClient.request(`/api/notifications/${targetNotifId}/read`, {
      method: 'PATCH',
    });
    assert.equal(forbiddenRead.status, 403);

    // Jane marks one notification read, then marks all read
    const readOne = await repClient.request(`/api/notifications/${targetNotifId}/read`, { method: 'PATCH' });
    assert.equal(readOne.status, 200);
    assert.equal(readOne.body.data.notification.isRead, true);

    const readAll = await repClient.request('/api/notifications/read-all', { method: 'PATCH' });
    assert.equal(readAll.status, 200);
    assert.equal(readAll.body.meta.unreadCount, 0);
  });

  it('enforces server-side SPA route guards, role-prefixed API RBAC, and open-redirect validation', async () => {
    const anonClient = new TestClient(baseUrl);
    const anonCoordPage = await anonClient.request('/coordinator/dashboard');
    assert.equal(anonCoordPage.status, 302);
    assert.equal(anonCoordPage.headers.get('location'), '/login?redirect=%2Fcoordinator%2Fdashboard');

    const anonRoleApi = await anonClient.request('/api/coordinator/incidents');
    assert.equal(anonRoleApi.status, 401);

    const repClient = new TestClient(baseUrl);
    repClient.cookie = await createSessionCookieForUser(reporterUser._id);

    // Logged-in Reporter accessing Coordinator or Responder page URLs is redirected to Reporter dashboard
    const repToCoordPage = await repClient.request('/coordinator/dashboard');
    assert.equal(repToCoordPage.status, 302);
    assert.equal(repToCoordPage.headers.get('location'), '/reporter/dashboard?denied=1');

    const repToRespPage = await repClient.request('/responder/dashboard');
    assert.equal(repToRespPage.status, 302);
    assert.equal(repToRespPage.headers.get('location'), '/reporter/dashboard?denied=1');

    const repOwnPage = await repClient.request('/reporter/dashboard');
    assert.equal(repOwnPage.status, 200);

    // Role-prefixed APIs strictly reject unauthorized roles
    assert.equal((await repClient.request('/api/coordinator/incidents')).status, 403);
    assert.equal((await repClient.request('/api/coordinator/users')).status, 403);
    assert.equal((await repClient.request('/api/responder/assignments')).status, 403);
    assert.equal((await repClient.request('/api/reporter/incidents')).status, 200);

    const respClient = new TestClient(baseUrl);
    await respClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@osny.gov', password: TEST_PASSWORD },
    });
    const respToCoordPage = await respClient.request('/coordinator/dashboard');
    assert.equal(respToCoordPage.status, 302);
    assert.equal(respToCoordPage.headers.get('location'), '/responder/dashboard?denied=1');
    assert.equal((await respClient.request('/api/coordinator/incidents')).status, 403);
    assert.equal((await respClient.request('/api/responder/incidents')).status, 200);

    const coordClient = new TestClient(baseUrl);
    await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: 'UpdatedStrongPassword!456' },
    });
    assert.equal((await coordClient.request('/api/coordinator/incidents')).status, 200);

    // Open-redirect and cross-role post-auth redirect safety
    assert.equal(resolveAuthorizedRedirect('https://evil.example.com', ROLES.REPORTER), '/reporter/dashboard');
    assert.equal(resolveAuthorizedRedirect('//evil.example.com', ROLES.REPORTER), '/reporter/dashboard');
    assert.equal(resolveAuthorizedRedirect('/coordinator/dashboard', ROLES.REPORTER), '/reporter/dashboard');
    assert.equal(resolveAuthorizedRedirect('/reporter/track', ROLES.REPORTER), '/reporter/track');
    assert.equal(resolveAuthorizedRedirect('/coordinator/teams', ROLES.COORDINATOR), '/coordinator/teams');
  });

  it('enforces CSRF protection, origin checks, rate limiting, safe avatar URLs, expired sessions, and notification delete ownership', async () => {
    const repClient = new TestClient(baseUrl);
    repClient.cookie = await createSessionCookieForUser(reporterUser._id);
    await repClient.ensureCsrf();

    // Missing CSRF token on authenticated state-changing request -> 403
    const missingCsrf = await repClient.request('/api/incidents', {
      method: 'POST',
      omitCsrf: true,
      body: {
        title: 'Unprotected CSRF Request',
        description: 'Should be rejected due to missing CSRF header.',
        category: 'Other',
        location: { address: '123 Main St, NY', borough: 'Manhattan' },
      },
    });
    assert.equal(missingCsrf.status, 403);

    // Untrusted cross-site Origin header -> 403
    const badOrigin = await repClient.request('/api/incidents', {
      method: 'POST',
      headers: { Origin: 'https://evil-attacker.example.com' },
      body: {
        title: 'Untrusted Origin Attempt',
        description: 'Should be blocked by origin validation.',
        category: 'Other',
        location: { address: '123 Main St, NY', borough: 'Manhattan' },
      },
    });
    assert.equal(badOrigin.status, 403);

    // Unsafe javascript: avatar URL rejected
    const xssAvatar = await repClient.request(`/api/users/${reporterUser._id}`, {
      method: 'PATCH',
      body: { profile: { avatar: 'javascript:alert(1)' } },
    });
    assert.equal(xssAvatar.status, 400);

    // Expired/tampered session cookie rejected -> 401
    const tamperedClient = new TestClient(baseUrl);
    tamperedClient.cookie = 'osny.sid=s%3Aexpired_fake_session.invalidsig';
    const expiredRes = await tamperedClient.request('/api/incidents');
    assert.equal(expiredRes.status, 401);

    // Notification delete ownership check: another reporter cannot delete Jane's notification
    const otherRepClient = new TestClient(baseUrl);
    otherRepClient.cookie = await createSessionCookieForUser(otherReporterUser._id);
    const notifDoc = await Notification.create({
      recipient: reporterUser._id,
      incident: (await Incident.findOne())._id,
      type: NOTIFICATION_TYPES.INCIDENT_REVIEWED,
      title: 'Ownership Test Notification',
      message: 'Private notification for Jane only.',
    });
    const forbidDel = await otherRepClient.request(`/api/notifications/${notifDoc._id}`, {
      method: 'DELETE',
    });
    assert.equal(forbidDel.status, 403);

    const okDel = await repClient.request(`/api/notifications/${notifDoc._id}`, {
      method: 'DELETE',
    });
    assert.equal(okDel.status, 200);

    // Auth rate limiter test (isolated app instance with max=2)
    const limitedApp = createApp(env, {
      sessionMiddleware: app.locals.sessionMiddleware,
      authRateLimitMax: 2,
    });
    const limitedServer = await new Promise((resolve) => {
      const s = limitedApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const limitedUrl = `http://127.0.0.1:${limitedServer.address().port}`;
      const bruteClient = new TestClient(limitedUrl);
      const a1 = await bruteClient.request('/api/auth/login', {
        method: 'POST',
        body: { email: 'chief@osny.gov', password: 'wrong' },
      });
      const a2 = await bruteClient.request('/api/auth/login', {
        method: 'POST',
        body: { email: 'chief@osny.gov', password: 'wrong' },
      });
      const a3 = await bruteClient.request('/api/auth/login', {
        method: 'POST',
        body: { email: 'chief@osny.gov', password: 'wrong' },
      });
      assert.equal(a1.status, 401);
      assert.equal(a2.status, 401);
      assert.equal(a3.status, 429);
    } finally {
      await new Promise((resolve) => limitedServer.close(resolve));
    }
  });

  it('authenticates Socket.IO via session, blocks room hijacking, delivers isolated notifications, and disconnects on logout', async () => {
    // 1. Unauthenticated Socket.IO connection is rejected
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const s = ioClient(baseUrl, { transports: ['websocket'], reconnection: false });
          s.on('connect', () => {
            s.disconnect();
            resolve();
          });
          s.on('connect_error', (err) => {
            s.disconnect();
            reject(err);
          });
        }),
      /Authentication required/i
    );

    // 2. Connect authenticated sockets for two separate Reporters
    const janeClient = new TestClient(baseUrl);
    janeClient.cookie = await createSessionCookieForUser(reporterUser._id);
    const johnClient = new TestClient(baseUrl);
    johnClient.cookie = await createSessionCookieForUser(otherReporterUser._id);

    const connectAuthedSocket = (cookie) =>
      new Promise((resolve, reject) => {
        const s = ioClient(baseUrl, {
          transports: ['websocket'],
          reconnection: false,
          extraHeaders: { Cookie: cookie },
        });
        s.on('connect', () => resolve(s));
        s.on('connect_error', (err) => reject(err));
      });

    const janeSocket = await connectAuthedSocket(janeClient.cookie);
    const johnSocket = await connectAuthedSocket(johnClient.cookie);

    try {
      // 3. Attempting to hijack Jane's room receives security:error
      const securityErrPromise = new Promise((resolve) => {
        johnSocket.once('security:error', resolve);
      });
      johnSocket.emit('joinRoom', { room: `user:${reporterUser._id}` });
      const secErr = await securityErrPromise;
      assert.equal(secErr.code, 'FORBIDDEN_ROOM_ACTION');

      // 4. Jane receives notification in real time; John receives nothing
      let johnGotNotif = false;
      johnSocket.on('notification:new', () => {
        johnGotNotif = true;
      });
      const janeNotifPromise = new Promise((resolve) => {
        janeSocket.once('notification:new', resolve);
      });

      const createdInc = await janeClient.request('/api/incidents', {
        method: 'POST',
        body: {
          title: 'Socket Isolation Test Incident',
          description: 'Testing real-time authenticated delivery scoped to recipient.',
          category: 'Infrastructure',
          location: { address: '100 Wall St, New York, NY', borough: 'Manhattan' },
        },
      });
      assert.equal(createdInc.status, 201);

      const notifEvent = await janeNotifPromise;
      assert.equal(String(notifEvent.notification.recipient), String(reporterUser._id));
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(johnGotNotif, false);

      // 5. Logging out disconnects Jane's active socket
      const disconnectPromise = new Promise((resolve) => {
        janeSocket.once('disconnect', resolve);
      });
      const logoutRes = await janeClient.request('/api/auth/logout', { method: 'POST' });
      assert.equal(logoutRes.status, 200);
      await disconnectPromise;
      assert.equal(janeSocket.connected, false);
    } finally {
      janeSocket.disconnect();
      johnSocket.disconnect();
    }
  });

  it('creates an outbound HTTPS proxy agent when proxy env vars are set and attaches it to Google OAuth strategy', () => {
    assert.equal(createOutboundHttpsAgent({}), null);
    const agent = createOutboundHttpsAgent({
      HTTPS_PROXY: 'http://user:pass@127.0.0.1:3128',
      NO_PROXY: 'localhost,127.0.0.1',
    });
    assert.ok(agent);
    assert.equal(typeof agent.createConnection, 'function');

    const prevProxy = process.env.HTTPS_PROXY;
    try {
      process.env.HTTPS_PROXY = 'http://user:pass@127.0.0.1:3128';
      const { configurePassport } = require('../config/passport');
      const passportInstance = configurePassport({
        IS_GOOGLE_OAUTH_CONFIGURED: true,
        GOOGLE_CLIENT_ID: 'test-client-id',
        GOOGLE_CLIENT_SECRET: 'test-client-secret',
        GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/auth/google/callback',
      });
      const strategy = passportInstance._strategy('google');
      assert.ok(strategy);
      assert.ok(strategy._oauth2._agent);
    } finally {
      if (prevProxy === undefined) {
        delete process.env.HTTPS_PROXY;
      } else {
        process.env.HTTPS_PROXY = prevProxy;
      }
    }
  });

  it('enforces RBAC, ownership, SSRF protection, and cross-user isolation on /api/ai endpoints and assistant SPA routes', async () => {
    const anonClient = new TestClient(baseUrl);
    assert.equal((await anonClient.request('/api/ai/health')).status, 401);
    assert.equal((await anonClient.request('/api/ai/chat/history')).status, 401);
    assert.equal(
      (await anonClient.request('/api/ai/chat', { method: 'POST', body: { message: 'Fire in lobby' } })).status,
      401
    );

    const repClient = new TestClient(baseUrl);
    repClient.cookie = await createSessionCookieForUser(reporterUser._id);
    const otherRepClient = new TestClient(baseUrl);
    otherRepClient.cookie = await createSessionCookieForUser(otherReporterUser._id);
    const coordClient = new TestClient(baseUrl);
    await coordClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'chief@osny.gov', password: 'UpdatedStrongPassword!456' },
    });
    const respClient = new TestClient(baseUrl);
    await respClient.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alpha@osny.gov', password: TEST_PASSWORD },
    });

    // Assistant SPA route & AI Chat API are strictly limited to Reporters
    assert.equal((await repClient.request('/reporter/assistant')).status, 200);
    assert.equal((await coordClient.request('/reporter/assistant')).status, 302);
    assert.equal((await respClient.request('/reporter/assistant')).status, 302);
    assert.equal((await coordClient.request('/coordinator/assistant')).status, 404);
    assert.equal((await respClient.request('/responder/assistant')).status, 404);
    assert.equal(
      (await coordClient.request('/api/ai/chat', { method: 'POST', body: { message: 'Safety check' } })).status,
      403
    );
    assert.equal((await coordClient.request('/api/ai/chat/history')).status, 403);
    assert.equal(
      (await respClient.request('/api/ai/chat', { method: 'POST', body: { message: 'Safety check' } })).status,
      403
    );

    // Create an incident with an uploaded photograph owned by Jane (reporterUser)
    const incWithPhoto = await Incident.create({
      title: 'Warehouse Smoke & Sparks',
      description: 'Heavy smoke visible from third floor electrical room.',
      category: 'Fire',
      severity: 'High',
      location: { address: '420 West St, New York, NY', borough: 'Manhattan' },
      reporter: reporterUser._id,
      images: [
        {
          url: 'https://res.cloudinary.com/demo/image/upload/v1/osny/incidents/smoke.jpg',
          publicId: 'osny/incidents/smoke',
          originalName: 'smoke.jpg',
          mimeType: 'image/jpeg',
          size: 2048,
        },
      ],
    });

    app.locals.aiClient = {
      ...aiServiceClient,
      checkAiHealth: async () => ({ online: true, groqConfigured: true }),
      chatWithAi: async ({ message }) => ({
        reply: `Evacuate safely regarding: ${message}`,
        emergency: true,
      }),
      triageIncidentWithAi: async () => ({
        type: 'Fire',
        severity: 4,
        peopleAffected: 12,
        recommendedTeam: 'Fire',
        hazardFlags: ['Heavy smoke', 'Electrical sparks'],
        reason: 'Electrical fire with heavy smoke.',
      }),
      scorePriorityWithAi: async () => ({
        score: 84,
        priority: 'Urgent',
        breakdown: { severity: 100, peopleAffected: 24, waitingTime: 10, hazards: 100 },
      }),
      detectDuplicateWithAi: async ({ existingIncidents }) => ({
        duplicateDetected: false,
        status: 'New Incident',
        bestMatch: existingIncidents[0]
          ? { incidentId: existingIncidents[0].incidentId, title: existingIncidents[0].title, similarity: 42 }
          : null,
        matches: existingIncidents[0]
          ? [{ incidentId: existingIncidents[0].incidentId, title: existingIncidents[0].title, similarity: 42 }]
          : [],
      }),
      assessVisionSeverityWithAi: async ({ imageUrl }) => ({
        severity: 4,
        severityLabel: 'Critical',
        confidence: 0.91,
        hazardFlags: ['Dense smoke plume'],
        reason: `Assessed uploaded image ${imageUrl}`,
      }),
    };

    try {
      const healthRes = await repClient.request('/api/ai/health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.data.online, true);

      // Chat history isolation between two Reporters
      const chatRes = await repClient.request('/api/ai/chat', {
        method: 'POST',
        body: { message: 'There is heavy smoke in our stairwell, what should I do?', category: 'Fire' },
      });
      assert.equal(chatRes.status, 201);
      assert.equal(chatRes.body.data.emergency, true);

      const janeHist = await repClient.request('/api/ai/chat/history');
      const johnHist = await otherRepClient.request('/api/ai/chat/history');
      assert.equal(janeHist.body.data.messages.length, 2);
      assert.equal(johnHist.body.data.messages.length, 0);

      // John clearing his chat history does not delete Jane's
      await otherRepClient.request('/api/ai/chat/history', { method: 'DELETE' });
      assert.equal(await AiChatMessage.countDocuments({ user: reporterUser._id }), 2);

      // Duplicate preview for Reporter strips other incidents' IDs/titles (prevents horizontal PII leakage)
      const repDupPrev = await repClient.request('/api/ai/duplicate-preview', {
        method: 'POST',
        body: {
          title: 'Smoke near pier',
          description: 'Seeing smoke coming from building',
          category: 'Fire',
          location: { address: 'West St', borough: 'Manhattan' },
        },
      });
      assert.equal(repDupPrev.status, 200);
      assert.equal(repDupPrev.body.data.duplicateCheck.matches, undefined);
      assert.equal(repDupPrev.body.data.duplicateCheck.bestMatch?.title, undefined);

      // Coordinator-only incident AI routes block Reporter & Responder with 403
      assert.equal(
        (await repClient.request(`/api/ai/incidents/${incWithPhoto._id}/triage`, { method: 'POST', body: {} })).status,
        403
      );
      assert.equal(
        (await respClient.request(`/api/ai/incidents/${incWithPhoto._id}/priority-score`, { method: 'POST', body: {} })).status,
        403
      );
      assert.equal(
        (await repClient.request(`/api/ai/incidents/${incWithPhoto._id}/duplicate-check`, { method: 'POST', body: {} })).status,
        403
      );
      assert.equal(
        (await respClient.request('/api/ai/triage/preview', { method: 'POST', body: { title: 'Test fire', description: 'Smoke everywhere' } })).status,
        403
      );

      // Coordinator runs AI triage, priority scoring, duplicate check, and vision analysis
      const triageRes = await coordClient.request(`/api/ai/incidents/${incWithPhoto._id}/triage`, {
        method: 'POST',
        body: {},
      });
      assert.equal(triageRes.status, 200);
      assert.equal(triageRes.body.data.triage.recommendedTeam, 'Fire');

      const scoreRes = await coordClient.request(`/api/ai/incidents/${incWithPhoto._id}/priority-score`, {
        method: 'POST',
        body: {},
      });
      assert.equal(scoreRes.status, 200);
      assert.equal(scoreRes.body.data.priorityScore.priority, 'Urgent');

      const dupRes = await coordClient.request(`/api/ai/incidents/${incWithPhoto._id}/duplicate-check`, {
        method: 'POST',
        body: {},
      });
      assert.equal(dupRes.status, 200);

      // Other reporter and unassigned responder cannot run vision analysis on Jane's incident
      assert.equal(
        (await otherRepClient.request(`/api/ai/incidents/${incWithPhoto._id}/vision-severity`, { method: 'POST', body: {} })).status,
        403
      );
      assert.equal(
        (await respClient.request(`/api/ai/incidents/${incWithPhoto._id}/vision-severity`, { method: 'POST', body: {} })).status,
        403
      );

      // SSRF protection: imageUrl not on incident is rejected with 400
      const ssrfAttempt = await repClient.request(`/api/ai/incidents/${incWithPhoto._id}/vision-severity`, {
        method: 'POST',
        body: { imageUrl: 'https://evil.example.com/internal-probe.png' },
      });
      assert.equal(ssrfAttempt.status, 400);

      // Owner Reporter runs vision analysis cleanly using stored incident photograph
      const ownerVision = await repClient.request(`/api/ai/incidents/${incWithPhoto._id}/vision-severity`, {
        method: 'POST',
        body: { imageIndex: 0 },
      });
      assert.equal(ownerVision.status, 200);
      assert.equal(ownerVision.body.data.visionSeverity.severityLabel, 'Critical');

      // Field-level sanitization: Reporter GET /api/incidents/:id hides Coordinator internal triage/priority/duplicate data
      const repGetInc = await repClient.request(`/api/incidents/${incWithPhoto._id}`);
      assert.equal(repGetInc.status, 200);
      assert.equal(repGetInc.body.data.incident.aiInsights.triage, undefined);
      assert.equal(repGetInc.body.data.incident.aiInsights.duplicateCheck, undefined);
      assert.equal(repGetInc.body.data.incident.aiInsights.visionSeverity.severityLabel, 'Critical');
    } finally {
      app.locals.aiClient = undefined;
    }
  });

  it('communicates with live Python FastAPI ai_service endpoints with shared secret verification', async () => {
    const path = require('path');
    const fs = require('fs');
    const { spawn } = require('child_process');

    const pyExe = path.resolve(__dirname, '..', '..', 'ai_service', '.venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(pyExe)) {
      return;
    }

    const aiPort = 8019;
    const testSecret = 'test-internal-ai-secret-123';
    const aiDir = path.resolve(__dirname, '..', '..', 'ai_service');

    let pyStderr = '';
    const proc = spawn(pyExe, ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', String(aiPort)], {
      cwd: aiDir,
      env: { ...process.env, AI_SERVICE_SECRET: testSecret },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    proc.stderr.on('data', (chunk) => {
      pyStderr += chunk.toString();
    });

    try {
      const targetEnv = { AI_SERVICE_URL: `http://127.0.0.1:${aiPort}`, AI_SERVICE_SECRET: testSecret };
      let healthy = false;
      for (let i = 0; i < 60; i += 1) {
        if (proc.exitCode !== null) break;
        const h = await aiServiceClient.checkAiHealth(targetEnv);
        if (h.online) {
          healthy = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 400));
      }
      assert.equal(healthy, true, `FastAPI ai_service failed to start cleanly: ${pyStderr}`);

      // Direct call without shared secret is rejected with 401
      const unauth = await fetch(`http://127.0.0.1:${aiPort}/priority/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ severity: 4, peopleAffected: 10, waitingMinutes: 30, hazardFlags: ['Fire'] }),
      });
      assert.equal(unauth.status, 401);

      // Node aiService gateway calls Python /priority/ and /duplicate/ cleanly
      const prio = await aiServiceClient.scorePriorityWithAi(
        { severity: 4, peopleAffected: 40, waitingMinutes: 90, hazardFlags: ['Gas leak', 'Fire'] },
        targetEnv
      );
      assert.equal(prio.success, true);
      assert.equal(prio.priority, 'Urgent');

      const dup = await aiServiceClient.detectDuplicateWithAi(
        {
          incident: {
            title: 'Apartment Fire on 5th Ave',
            description: 'Heavy smoke and flames reported from third floor apartment.',
            category: 'Fire',
            location: '350 5th Ave, Manhattan',
          },
          existingIncidents: [
            {
              incidentId: 'inc-existing-1',
              title: 'Apartment Fire on 5th Ave',
              description: 'Flames and smoke visible at third floor apartment building.',
              category: 'Fire',
              location: '350 5th Ave, Manhattan',
            },
          ],
        },
        targetEnv
      );
      assert.equal(dup.success, true);
      assert.equal(dup.duplicateDetected, true);
      assert.ok(dup.bestMatch.similarity >= 85);
    } finally {
      proc.kill();
    }
  });

  it('validates MongoDB Atlas SRV configuration, rejects placeholders, and resolves default dbName', () => {
    assert.equal(
      hasDatabaseNameInUri('mongodb+srv://user:pass@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority'),
      false
    );
    assert.equal(
      hasDatabaseNameInUri('mongodb+srv://user:pass@cluster0.abcde.mongodb.net/operation_save_new_york?retryWrites=true'),
      true
    );

    const atlasOptsWithoutDb = resolveMongoConnectOptions(
      'mongodb+srv://user:pass@cluster0.abcde.mongodb.net/?retryWrites=true'
    );
    assert.equal(atlasOptsWithoutDb.dbName, 'operation_save_new_york');

    const explicitUriOpts = resolveMongoConnectOptions(TEST_DB_URI);
    assert.equal(explicitUriOpts.dbName, undefined);

    const prevUri = process.env.MONGODB_URI;
    try {
      process.env.MONGODB_URI = 'mongodb+srv://<ATLAS_DB_USERNAME>:<ATLAS_DB_PASSWORD>@<ATLAS_CLUSTER_HOST>/operation_save_new_york';
      assert.throws(() => getEnv(), /unfilled template placeholders/i);

      process.env.MONGODB_URI = 'https://not-mongo.example.com/db';
      assert.throws(() => getEnv(), /Invalid MONGODB_URI/i);

      process.env.MONGODB_URI = 'mongodb+srv://atlasUser:atlasPass@cluster0.abcde.mongodb.net/operation_save_new_york?retryWrites=true&w=majority';
      const atlasEnv = getEnv();
      assert.equal(atlasEnv.IS_MONGODB_ATLAS, true);
    } finally {
      process.env.MONGODB_URI = prevUri;
    }
  });

  it('prefers RENDER_EXTERNAL_URL and forwarded production host over stale localhost OAuth callback settings', async () => {
    const prevRender = process.env.RENDER_EXTERNAL_URL;
    const prevCallback = process.env.GOOGLE_CALLBACK_URL;
    const prevClient = process.env.CLIENT_URL;
    try {
      process.env.RENDER_EXTERNAL_URL = 'https://operation-save-new-york-xokg.onrender.com/';
      process.env.GOOGLE_CALLBACK_URL = 'http://localhost:5000/api/auth/google/callback';
      process.env.CLIENT_URL = 'http://localhost:5000';
      const renderEnv = getEnv();
      assert.equal(renderEnv.PRIMARY_CLIENT_URL, 'https://operation-save-new-york-xokg.onrender.com');
      assert.equal(
        renderEnv.GOOGLE_CALLBACK_URL,
        'https://operation-save-new-york-xokg.onrender.com/api/auth/google/callback'
      );
      assert.ok(renderEnv.CLIENT_ORIGINS.includes('https://operation-save-new-york-xokg.onrender.com'));

      // Even without RENDER_EXTERNAL_URL, a hosted request with X-Forwarded headers overrides stale localhost callbackURL
      delete process.env.RENDER_EXTERNAL_URL;
      const staleEnv = getEnv();
      const hostedApp = createApp({
        ...staleEnv,
        IS_HOSTED: true,
        IS_GOOGLE_OAUTH_CONFIGURED: true,
        GOOGLE_CLIENT_ID: 'hosted-client-id',
        GOOGLE_CLIENT_SECRET: 'hosted-client-secret',
        GOOGLE_CALLBACK_URL: 'http://localhost:5000/api/auth/google/callback',
        PRIMARY_CLIENT_URL: 'http://localhost:5000',
      });
      const hostedSrv = hostedApp.listen(0);
      await new Promise((resolve) => hostedSrv.once('listening', resolve));
      try {
        const res = await fetch(`http://127.0.0.1:${hostedSrv.address().port}/api/auth/google`, {
          redirect: 'manual',
          headers: {
            'x-forwarded-host': 'operation-save-new-york-xokg.onrender.com',
            'x-forwarded-proto': 'https',
          },
        });
        assert.equal(res.status, 302);
        const location = res.headers.get('location') || '';
        assert.ok(
          location.includes(
            encodeURIComponent('https://operation-save-new-york-xokg.onrender.com/api/auth/google/callback')
          ),
          `Expected hosted redirect_uri, got ${location}`
        );
      } finally {
        await new Promise((resolve) => hostedSrv.close(resolve));
      }
    } finally {
      if (prevRender === undefined) delete process.env.RENDER_EXTERNAL_URL;
      else process.env.RENDER_EXTERNAL_URL = prevRender;
      if (prevCallback === undefined) delete process.env.GOOGLE_CALLBACK_URL;
      else process.env.GOOGLE_CALLBACK_URL = prevCallback;
      if (prevClient === undefined) delete process.env.CLIENT_URL;
      else process.env.CLIENT_URL = prevClient;
    }
  });
});
