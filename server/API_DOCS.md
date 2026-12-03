# Operation: Save New York — Backend API Documentation

Base URL: `http://localhost:5000/api`

All responses follow a consistent JSON envelope:

**Success:**
```json
{
  "success": true,
  "message": "Human-readable description",
  "data": {},
  "meta": {}
}
```

**Error:**
```json
{
  "success": false,
  "status": "fail",
  "message": "Error summary",
  "errors": ["Optional validation details"]
}
```

---

## 1. Health Check

### `GET /api/health`
- **Auth:** Public
- **Response (`200`):**
```json
{
  "success": true,
  "message": "Operation: Save New York API is running",
  "data": {
    "status": "ok",
    "timestamp": "2026-12-01T14:30:00.000Z"
  }
}
```

---

## 2. Authentication APIs (`/api/auth`)

### `POST /api/auth/register`
- **Auth:** Public (creates a `Reporter` account with local credentials)
- **Request Body:**
```json
{
  "name": "Jane Citizen",
  "email": "jane@example.com",
  "password": "YourSecurePassword123",
  "profile": {
    "phone": "212-555-0150"
  }
}
```
- **Response (`201`):** Creates Reporter account, sets `HttpOnly` session cookie `osny.sid`, and returns user object. Rejects attempts to self-assign `Coordinator` or `Responder` roles with `403`.

### `POST /api/auth/login`
- **Auth:** Public (Local accounts: `Coordinator`, `Responder`, and registered `Reporter` accounts)
- **Request Body:**
```json
{
  "email": "coordinator@osny.gov",
  "password": "YourSecurePassword123"
}
```
- **Response (`200`):** Sets `HttpOnly` session cookie `osny.sid` (persisted in MongoDB) and returns user object.

### `GET /api/auth/csrf`
- **Auth:** Public (issues session-bound CSRF token for `X-CSRF-Token` header on mutating requests)
- **Response (`200`):** Returns `{ "csrfToken": "..." }` and sets readable `osny.xsrf` cookie.

### `GET /api/auth/google`
- **Auth:** Public (Reporter accounts)
- **Query Params:** Optional validated local `returnTo` path
- **Behavior:** Stores OAuth CSRF `state` in session and redirects to Google OAuth 2.0 consent screen. Returns `503` if Google OAuth credentials are not configured.

### `GET /api/auth/google/callback`
- **Auth:** Google OAuth callback
- **Behavior:** Validates OAuth `state`, establishes regenerated persistent session for the Reporter, and redirects to `${CLIENT_URL}/reporter/dashboard` (or validated Reporter return path; `${CLIENT_URL}/login?error=...` on failure).

### `POST /api/auth/logout`
- **Auth:** Authenticated (requires `X-CSRF-Token`)
- **Response (`200`):** Destroys MongoDB session, disconnects user Socket.IO connections, and clears `osny.sid` / `osny.xsrf` cookies.

### `GET /api/auth/me`
- **Auth:** Authenticated (`401` if unauthenticated)
- **Response (`200`):** Returns `{ "user": { ... } }`.

### `GET /api/auth/status`
- **Auth:** Public
- **Response (`200`):** Returns `{ "authenticated": true|false, "user": { ... } | null }`.

---

## 3. User APIs (`/api/users`)

### `POST /api/users`
- **Auth:** `Coordinator`
- **Request Body:**
```json
{
  "name": "Responder Alpha",
  "email": "alpha@osny.gov",
  "password": "StrongPassword123",
  "role": "Responder",
  "team": "674c1234abcd5678ef901234",
  "profile": {
    "phone": "212-555-0101",
    "badgeNumber": "RESP-101",
    "department": "FDNY Rescue"
  }
}
```
- **Response (`201`):** Created user (password excluded).

### `GET /api/users`
- **Auth:** `Coordinator`
- **Query Params:** `role`, `isActive`, `team`, `search`, `page`, `limit`

### `GET /api/users/:id`
- **Auth:** `Coordinator` (any user) or Self (`Reporter`/`Responder` own ID only)

### `PATCH /api/users/:id`
- **Auth:** `Coordinator` (profile, `isActive`, `team`, local `role`) or Self (`name`, `profile` only)

### `PATCH /api/users/me/password`
- **Auth:** Authenticated (`local` accounts only)
- **Request Body:**
```json
{
  "currentPassword": "OldPassword123",
  "newPassword": "NewStrongPassword456"
}
```

---

## 4. Incident APIs (`/api/incidents`)

Lifecycle: `Reported` → `Reviewed` → `Prioritised` → `Dispatched` → `In Progress` → `Resolved`

### `POST /api/incidents`
- **Auth:** `Reporter`
- **Content-Type:** `application/json` OR `multipart/form-data` (with `images` field accepting up to 5 JPEG/PNG/WebP photographs, max 5MB each; `location` passed as JSON string in multipart mode)
- **Request Body:**
```json
{
  "title": "Transformer Explosion on 5th Ave",
  "description": "Heavy smoke and electrical sparks near subway entrance.",
  "category": "Fire",
  "severity": "High",
  "location": {
    "address": "350 5th Ave, New York, NY",
    "borough": "Manhattan",
    "landmark": "Near Empire State Building",
    "coordinates": { "lat": 40.7484, "lng": -73.9857 }
  }
}
```
- **Response (`201`):** Incident created with initial `status: "Reported"` and uploaded Cloudinary `images` metadata (`url`, `publicId`).

### `GET /api/incidents`
- **Auth:** Authenticated (Role-scoped: `Reporter` sees own incidents; `Responder` sees incidents assigned to their team; `Coordinator` sees all)
- **Query Params:** `status`, `category`, `severity`, `priority`, `borough`, `page`, `limit`

### `GET /api/incidents/:id`
- **Auth:** `Coordinator`, owner `Reporter`, or `Responder` in `assignedTeam`

### `PATCH /api/incidents/:id`
- **Auth:** Owner `Reporter` (only while `Reported`) or `Coordinator` (while not `Resolved`; cannot bypass workflow statuses)

### `DELETE /api/incidents/:id`
- **Auth:** Owner `Reporter` (only while `Reported`) or `Coordinator` (while `Reported` or `Reviewed`)

### `PATCH /api/incidents/:id/review`
- **Auth:** `Coordinator` (`Reported` → `Reviewed`)
- **Request Body:** `{ "notes": "Verified via 911 audio" }`

### `PATCH /api/incidents/:id/prioritise`
- **Auth:** `Coordinator` (`Reviewed` → `Prioritised`)
- **Request Body:** `{ "priority": "Urgent", "severity": "Critical", "note": "Escalated" }`

### `PATCH /api/incidents/:id/dispatch`
- **Auth:** `Coordinator` (`Prioritised` → `Dispatched`)
- **Request Body:** `{ "teamId": "674c...", "notes": "Proceed with caution" }`

### `PATCH /api/incidents/:id/status`
- **Auth:** `Responder` (member of `assignedTeam`; `Dispatched` → `In Progress` → `Resolved`)
- **Request Body:** `{ "status": "In Progress", "note": "On scene" }`

### `POST /api/incidents/:id/progress`
- **Auth:** `Coordinator` or `Responder` (member of `assignedTeam`)
- **Request Body:** `{ "note": "Perimeter secured, awaiting ConEd." }`

---

## 5. Team APIs (`/api/teams`)

### `POST /api/teams`
- **Auth:** `Coordinator`
- **Request Body:**
```json
{
  "name": "Engine 42",
  "teamType": "Fire",
  "members": ["674c..."],
  "contactInfo": { "phone": "212-555-0199", "radioChannel": "TAC-1" },
  "baseLocation": "Midtown Station 42"
}
```

### `GET /api/teams`
- **Auth:** `Coordinator` (all teams) or `Responder` (own teams)
- **Query Params:** `status`, `teamType`, `isActive`, `page`, `limit`

### `GET /api/teams/:id`
- **Auth:** `Coordinator` or `Responder` (member only)

### `PATCH /api/teams/:id`
- **Auth:** `Coordinator`

### `PATCH /api/teams/:id/status`
- **Auth:** `Coordinator` or `Responder` (member only)
- **Request Body:** `{ "status": "Available" | "Dispatched" | "Busy" | "Offline" }`

### `DELETE /api/teams/:id`
- **Auth:** `Coordinator` (blocked if team has active assigned incidents)

---

## 6. Assignment APIs (`/api/assignments`)

### `POST /api/assignments`
- **Auth:** `Coordinator`
- **Request Body:** `{ "incidentId": "674c...", "teamId": "674c...", "notes": "Priority dispatch" }`

### `GET /api/assignments`
- **Auth:** `Coordinator` (all) or `Responder` (own team assignments)
- **Query Params:** `status`, `team`, `incident`, `page`, `limit`

### `GET /api/assignments/:id`
- **Auth:** `Coordinator` or `Responder` (member of assigned team)

### `PATCH /api/assignments/:id/status`
- **Auth:** `Responder` (`Assigned` → `Active` → `Completed`) or `Coordinator` (`Assigned` → `Cancelled`)
- **Request Body:** `{ "status": "Active" | "Completed" | "Cancelled", "notes": "Optional note" }`

---

## 7. Public Config & Notification APIs

### `GET /api/config/public`
- **Auth:** Public
- **Response (`200`):** Returns `{ "mapboxPublicToken": "...", "mapboxConfigured": true|false, "googleOAuthConfigured": true|false, "cloudinaryConfigured": true|false }` (never exposes secret keys).

### `GET /api/notifications`
- **Auth:** Authenticated
- **Query Params:** `unreadOnly` (`true`), `page`, `limit`
- **Response (`200`):** Returns user's notifications sorted newest first, plus `meta.unreadCount`.

### `PATCH /api/notifications/:id/read`
- **Auth:** Authenticated (recipient only)
- **Response (`200`):** Marks notification read and returns updated `meta.unreadCount`.

### `PATCH /api/notifications/read-all`
- **Auth:** Authenticated
- **Response (`200`):** Marks all unread notifications for the user as read.

### `DELETE /api/notifications/:id`
- **Auth:** Authenticated (recipient only)
- **Response (`200`):** Deletes the notification and returns updated `meta.unreadCount`.

---

## 8. Role-Scoped API Aliases & Socket.IO Notifications

- **Role-Prefixed REST Routes** (`401` if unauthenticated, `403` for any other role):
  - `/api/reporter/incidents`, `/api/reporter/notifications` (`Reporter` only)
  - `/api/coordinator/incidents`, `/api/coordinator/teams`, `/api/coordinator/assignments`, `/api/coordinator/users`, `/api/coordinator/notifications` (`Coordinator` only)
  - `/api/responder/incidents`, `/api/responder/teams`, `/api/responder/assignments`, `/api/responder/notifications` (`Responder` only)
- **Socket.IO Real-Time Channel (`/socket.io/`):**
  - Authenticates using the server-side `express-session` + Passport session cookie (`osny.sid`). Unauthenticated or inactive connections are rejected.
  - Clients are automatically placed in their own server-controlled room (`user:<userId>`); arbitrary client room join/subscribe events emit `security:error` (`FORBIDDEN_ROOM_ACTION`).
  - Events emitted strictly to intended recipients: `notification:new`, `notification:read`, `notification:read-all`, `notification:deleted`.

---

## 9. AI Emergency Intelligence APIs (`/api/ai`)

All `/api/ai/*` endpoints require an active authenticated session (`401` if unauthenticated) and CSRF protection (`X-CSRF-Token` on mutations) and proxy requests securely to the FastAPI microservice (`AI_SERVICE_URL`).

- `GET /api/ai/health` — Authenticated (`{ online, groqConfigured }`)
- `GET /api/ai/chat/history` / `DELETE /api/ai/chat/history` — Authenticated (user-scoped `AiChatMessage` history)
- `POST /api/ai/chat` — Authenticated (rate-limited; persists safety conversation strictly to `req.user._id`)
- `POST /api/ai/triage/preview` — `Reporter` or `Coordinator` (rate-limited draft analysis)
- `POST /api/ai/duplicate-preview` — `Reporter` (sanitized similarity notice only, no other reporters' titles/IDs) or `Coordinator`
- `POST /api/ai/incidents/:id/triage` — `Coordinator` only (persists `aiInsights.triage`)
- `POST /api/ai/incidents/:id/priority-score` — `Coordinator` only (persists weighted score `0–100` in `aiInsights.priorityScore`)
- `POST /api/ai/incidents/:id/duplicate-check` — `Coordinator` only (persists `aiInsights.duplicateCheck`)
- `POST /api/ai/incidents/:id/vision-severity` — `Coordinator`, owner `Reporter`, or assigned `Responder` (SSRF-safe lookup restricted to stored `incident.images`)

