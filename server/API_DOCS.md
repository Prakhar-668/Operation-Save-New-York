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

### `GET /api/auth/google`
- **Auth:** Public (Reporter accounts)
- **Behavior:** Redirects to Google OAuth 2.0 consent screen. Returns `503` if Google OAuth credentials are not configured.

### `GET /api/auth/google/callback`
- **Auth:** Google OAuth callback
- **Behavior:** Establishes regenerated persistent session for the Reporter and redirects to `${CLIENT_URL}/dashboard` (or `${CLIENT_URL}/login?error=...` on failure).

### `POST /api/auth/logout`
- **Auth:** Authenticated
- **Response (`200`):** Destroys MongoDB session and clears `osny.sid` cookie.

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
- **Response (`201`):** Incident created with initial `status: "Reported"`.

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

