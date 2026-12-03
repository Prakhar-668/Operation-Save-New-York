# Operation: Save New York

**An emergency incident reporting, triage, and response coordination platform.**

Operation: Save New York is a web-based platform for reporting emergencies, reviewing and prioritising incidents, coordinating response teams, and tracking response progress. It combines a browser-based frontend, a Node.js/Express application server, a MongoDB database, and a separate Python/FastAPI AI service.

The frontend is served by the Express server. The Express backend handles application data, authentication, authorization, sessions, notifications, and communication with the AI service. The AI service provides AI-assisted analysis through Groq.

---

## Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Application Architecture](#application-architecture)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Configuration](#configuration)
- [Installation and Setup](#installation-and-setup)
- [Running the Project](#running-the-project)
- [Demo Accounts and Database Seeding](#demo-accounts-and-database-seeding)
- [API and Documentation](#api-and-documentation)
- [Testing](#testing)
- [Optional Integrations](#optional-integrations)
- [Troubleshooting](#troubleshooting)
- [Security Notes](#security-notes)

---

## Features

### 1. Incident Reporting and Management
- Report incidents with a title, description, category, and location.
- Upload incident photographs.
- View incident information and follow its status.
- Filter and review incidents using the available incident attributes.
- Maintain incident progress updates and response history.

### 2. Role-Based Workspaces

The application supports three user roles:

- **Reporter:** Submit incidents, track submitted reports, and use the AI emergency assistant.
- **Coordinator:** Review and prioritise incidents, manage response teams and users, and create assignments.
- **Responder:** View assigned work, access team information, and update incident response progress.

Access to protected application routes and API operations is controlled by the backend.

### 3. Map-Based Incident Tracking
- Interactive maps powered by Mapbox GL JS.
- Incident markers and map popups.
- Map-based incident location selection.
- Location lookup through Mapbox geocoding.
- Responder map views and driving directions.
- A tactical SVG fallback is available when Mapbox is not configured or cannot be loaded.

### 4. AI-Assisted Emergency Features

The Python AI service provides the following capabilities:

- **Emergency AI Chat:** Offers practical, safety-oriented guidance for emergency-related questions.
- **Incident Triage:** Analyses incident descriptions and returns a suggested incident type, severity, estimated number of people affected, hazards, and recommended response team.
- **Smart Priority Scoring:** Calculates a priority score using severity, people affected, waiting time, and hazard flags.
- **Duplicate Incident Detection:** Compares incident descriptions, categories, and locations to identify likely or possible duplicate reports.
- **Image-Based Severity Assessment:** Analyses an incident photograph and returns a severity estimate, confidence value, hazard flags, and an explanation.

AI assessments are decision-support features. They should be reviewed by authorised personnel and must not replace emergency services or professional judgement.

### 5. Team and Assignment Management
- Create and manage response teams.
- View team availability and status.
- Assign incidents to response teams.
- Track assignment progress.
- Allow responders to update relevant response statuses.

### 6. Real-Time Notifications
- Socket.IO-based real-time notification delivery.
- Notification read and delete operations.
- Unread notification counts.
- Critical/urgent incident alerts and in-app toast notifications.
- Periodic data synchronisation with the backend.

### 7. Authentication and Security
- Local registration and login.
- Optional Google OAuth sign-in.
- Password hashing with bcrypt.
- Passport.js authentication.
- MongoDB-backed Express sessions.
- Role-based access control.
- CSRF protection, request validation, input sanitisation, security headers, and API rate limiting.
- Server-side access checks for protected resources.

---

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Main application server | Node.js, Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Authentication | Passport.js, passport-local, passport-google-oauth20, express-session |
| Session storage | connect-mongo |
| Password security | bcrypt |
| AI service | Python, FastAPI, Uvicorn |
| AI provider | Groq API |
| AI data validation | Pydantic |
| HTTP communication | HTTPX (Python), Node.js HTTP client |
| Text similarity | RapidFuzz |
| Image processing dependency | Pillow |
| File uploads | Multer |
| Image hosting | Cloudinary |
| Maps and geocoding | Mapbox GL JS v3.9.4 |
| Real-time communication | Socket.IO |
| Security middleware | Helmet, CORS, express-rate-limit |
| Environment configuration | dotenv |

**Frontend note:** The current frontend is built with plain HTML, CSS, and JavaScript. It does not use React or another frontend framework.

**Mapping note:** The current map implementation uses Mapbox GL JS. It does not use Leaflet.

---

## Application Architecture

The application is organised into three main parts:

1. **Frontend:** The browser interface in `front_end/`. It is served as static content by the Express application.
2. **Main backend:** The Node.js/Express server in `server/`. It manages users, sessions, incidents, teams, assignments, notifications, and application APIs.
3. **AI backend:** The Python/FastAPI service in `ai_service/`. It exposes AI endpoints and communicates with Groq when AI processing is requested.

### Request flow

```text
Browser
   |
   | HTML, CSS, JavaScript and API requests
   v
Node.js + Express server (port 5000)
   |
   |---- MongoDB: users, incidents, teams, assignments,
   |              notifications and sessions
   |
   |---- Socket.IO: authenticated real-time notifications
   |
   |---- HTTP requests to AI service
              |
              v
       FastAPI service (port 8001)
              |
              v
           Groq API
```

The browser normally communicates with the Express server. The Express backend communicates with the AI service using the configured `AI_SERVICE_URL`. The AI service can be protected with a shared internal secret.

---

## Project Structure

```text
Operation-Save-New-York/
│
├── front_end/
│   ├── assets/
│   │   └── nyc-hero.jpg
│   ├── index.html
│   ├── script_opsny.js
│   └── styles_opsny.css
│
├── server/
│   ├── config/
│   │   ├── cloudinary.js
│   │   ├── db.js
│   │   ├── env.js
│   │   ├── passport.js
│   │   ├── session.js
│   │   └── socket.js
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── scripts/
│   │   └── seed.js
│   ├── services/
│   ├── tests/
│   ├── utils/
│   ├── .env.example
│   ├── package.json
│   ├── package-lock.json
│   ├── app.js
│   └── server.js
│
├── ai_service/
│   ├── routes/
│   ├── services/
│   ├── app.py
│   ├── schemas.py
│   └── requirements.txt
│
└── README.md
```

---

## Prerequisites

Install the following before setting up the project:

| Software / Service | Purpose |
|---|---|
| Node.js and npm | Run the Express backend and install JavaScript dependencies |
| Python 3.10 or newer | Run the FastAPI AI service |
| MongoDB | Store application data and sessions |
| Groq API key | Enable Groq-powered AI features |
| Mapbox public access token | Enable interactive maps and map-related features |
| Cloudinary account | Enable hosted incident image uploads (optional) |
| Google OAuth credentials | Enable Google sign-in (optional) |

Check your installations:

```bash
node --version
npm --version
python --version
```

MongoDB must be running and reachable using the connection string configured in `server/.env`. You can use a local MongoDB installation or a MongoDB Atlas connection string.

---

## Configuration

The project uses separate environment files for the Node.js backend and Python AI service.

### 1. Configure the Node.js backend

Open a terminal at the project root and copy the example environment file.

**Windows PowerShell:**

```powershell
Copy-Item server/.env.example server/.env
```

**macOS / Linux:**

```bash
cp server/.env.example server/.env
```

Open `server/.env` and configure the values:

```env
NODE_ENV=development
PORT=5000

MONGODB_URI=mongodb://127.0.0.1:27017/operation_save_new_york

SESSION_SECRET=replace_with_a_long_random_secret
SESSION_MAX_AGE_MS=86400000

CLIENT_URL=http://localhost:5000

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

MAPBOX_PUBLIC_TOKEN=your_mapbox_public_token

AI_SERVICE_URL=http://127.0.0.1:8001
AI_SERVICE_SECRET=use_the_same_random_secret_in_both_services

SEED_PASSWORD=choose_a_demo_password_at_least_8_characters
```

Important configuration notes:

- `MONGODB_URI` is required. The default above uses a local MongoDB database.
- `SESSION_SECRET` is required. Replace the placeholder with a long, random secret.
- `MAPBOX_PUBLIC_TOKEN` should be a Mapbox **public** token (normally beginning with `pk.`). Never put a Mapbox secret token (`sk.`) in browser-accessible configuration.
- `AI_SERVICE_URL` should point to the running FastAPI service.
- `AI_SERVICE_SECRET` is recommended. Use the same value in `server/.env` and `ai_service/.env`.
- `SEED_PASSWORD` is required only when running the seed script. It must contain at least eight characters.
- Google OAuth and Cloudinary values can be left empty if those optional integrations are not being used.

If your MongoDB database is hosted on Atlas, replace the local `MONGODB_URI` with your Atlas connection string.

### 2. Configure the Python AI service

Create `ai_service/.env` manually. This file is not included in the repository by default.

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=llama-3.3-70b-versatile
GROQ_VISION_MODEL=qwen/qwen3.8-27b

AI_SERVICE_SECRET=use_the_same_random_secret_as_server_env
```

Notes:

- `GROQ_API_KEY` is required for Groq-powered AI features.
- `GROQ_MODEL` is optional; the code defaults to `llama-3.3-70b-versatile`.
- `GROQ_VISION_MODEL` is optional; the code defaults to `qwen/qwen3.8-27b`.
- The `AI_SERVICE_SECRET` value must match the value in `server/.env`. When configured, the AI service checks the `X-AI-Service-Secret` header on its registered AI routes.
- Keep both `.env` files private. Never commit real credentials to Git.

---

## Installation and Setup

Run the following steps from the project root unless a command says otherwise.

### Step 1: Install Node.js backend dependencies

Open a terminal:

```bash
cd server
npm ci
```

`npm ci` installs the exact dependency versions recorded in `package-lock.json`.

### Step 2: Create a Python virtual environment

Open a **second terminal** at the project root:

```bash
cd ai_service
python -m venv .venv
```

Activate it on Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

If PowerShell blocks script activation, run the following in that terminal and activate again:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

On macOS / Linux:

```bash
source .venv/bin/activate
```

### Step 3: Install Python dependencies

Make sure the virtual environment is active and that the terminal is inside `ai_service/`:

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### Step 4: Configure environment files

Complete the [Configuration](#configuration) section before starting the application.

At minimum, configure:

- `server/.env`: MongoDB URI and session secret.
- `ai_service/.env`: Groq API key and the matching AI service secret if internal-secret protection is enabled.

---

## Running the Project

The Node.js backend and Python AI service must run simultaneously. Start them in **two separate terminals**.

### Terminal 1: Start the AI service

```bash
cd ai_service
```

Activate the virtual environment if it is not already active.

**Windows PowerShell:**

```powershell
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux:**

```bash
source .venv/bin/activate
```

Start FastAPI:

```bash
python -m uvicorn app:app --reload --host 127.0.0.1 --port 8001
```

The AI service will be available at:

- Service root: `http://127.0.0.1:8001/`
- Health check: `http://127.0.0.1:8001/health`
- Interactive API docs: `http://127.0.0.1:8001/docs`

### Terminal 2: Start the main application

From the project root:

```bash
cd server
npm run dev
```

The Express server will start on the configured port (default: `5000`) and serve the frontend.

Open the application in your browser:

**http://localhost:5000**

The frontend should be accessed through this Express server rather than by opening `front_end/index.html` directly. This ensures that application API requests, sessions, protected routes, and Socket.IO use the intended server.

### Production-style Node.js start

To start the Node.js server without the development watch mode:

```bash
cd server
npm start
```

---

## Demo Accounts and Database Seeding

The repository includes a seed script that creates initial local demo users and response teams if they do not already exist.

Before running it:

1. Make sure MongoDB is running.
2. Configure `MONGODB_URI` and `SESSION_SECRET` in `server/.env`.
3. Set `SEED_PASSWORD` in `server/.env` to a password containing at least eight characters.

Run:

```bash
cd server
npm run seed
```

The seed script creates these accounts if they do not already exist:

| Role | Email |
|---|---|
| Coordinator | `coordinator@osny.gov` |
| Responder | `responder.alpha@osny.gov` |
| Responder | `responder.bravo@osny.gov` |
| Reporter | `reporter@osny.gov` |

**For these seeded accounts, the password is the value you configured as `SEED_PASSWORD`.** The script does not reset the password of an account that already exists.

These are development/demo accounts. Do not use the seed password or demo accounts in a production deployment.

---

## API and Documentation

The main backend exposes its API under `/api`.

Useful endpoints include:

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Main backend health check |
| `GET /api/config/public` | Public frontend configuration, including Mapbox availability |
| `/api/auth` | Authentication and session operations |
| `/api/incidents` | Incident reporting and management |
| `/api/teams` | Response team operations |
| `/api/assignments` | Assignment operations |
| `/api/notifications` | Notification operations |
| `/api/users` | User management |
| `/api/ai` | AI integration endpoints |

The AI service exposes the following route groups:

| AI route | Purpose |
|---|---|
| `POST /chat/` | Emergency AI chat |
| `POST /triage/` | Incident triage |
| `POST /priority/` | Priority calculation |
| `POST /duplicate/` | Duplicate incident analysis |
| `POST /severity/` | Image-based severity assessment |
| `GET /health` | AI service health and Groq configuration status |

The AI service routes are intended to be called through the main backend integration. When `AI_SERVICE_SECRET` is configured, direct requests to the protected AI routes must include the matching `X-AI-Service-Secret` header.

For more detailed main-backend endpoint information, see [`server/API_DOCS.md`](server/API_DOCS.md).

---

## Testing

The Node.js backend includes automated API integration tests using Node's built-in test runner.

Before running the tests:

- Ensure MongoDB is running.
- Ensure the test database is reachable.
- The tests use `TEST_MONGODB_URI` if provided; otherwise, they use `mongodb://127.0.0.1:27017/operation_save_new_york_test`.

Run the tests:

```bash
cd server
npm test
```

**Important:** The test suite drops the database selected by `TEST_MONGODB_URI` (or the default test database) during setup and teardown. Never point this variable at a database containing data you want to keep.

---

## Optional Integrations

### Mapbox
A valid Mapbox public token is needed for interactive Mapbox maps, geocoding, and map-related functionality. Without a configured token, the frontend can use its tactical SVG fallback where implemented.

### Cloudinary
Configure the three Cloudinary values in `server/.env` to enable hosted incident photograph uploads:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

### Google OAuth
Google sign-in is optional. Configure the following in `server/.env` and in the Google OAuth application settings:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALLBACK_URL`

The callback URL configured with Google must match the URL used by the application.

### Groq
A valid `GROQ_API_KEY` is required for the Groq-powered chat, triage, and image-analysis features. The AI service health endpoint reports whether the key is configured; it does not guarantee that the provider is reachable or that every model request will succeed.

---

## Troubleshooting

### 1. `Missing required environment variable: MONGODB_URI`
Create `server/.env` from `server/.env.example` and configure `MONGODB_URI`.

### 2. `Missing required environment variable: SESSION_SECRET`
Set a non-empty `SESSION_SECRET` in `server/.env`.

### 3. MongoDB connection refused
Check that MongoDB is running and that the connection string is correct. For Atlas, check the database user, password, network access rules, and URI.

### 4. AI service is unreachable
- Confirm the FastAPI service is running on port `8001`.
- Check that `AI_SERVICE_URL` in `server/.env` matches the actual AI service address.
- Check the AI service terminal for Python errors.
- If using `AI_SERVICE_SECRET`, confirm that both services have exactly the same value.

### 5. Groq API errors
Check that `GROQ_API_KEY` is valid, that the selected model is available to your account, and that the provider request has not failed due to quota, network, or service availability.

### 6. Mapbox map is not loading
Check that `MAPBOX_PUBLIC_TOKEN` is a valid public token beginning with `pk.` and that the browser can access Mapbox resources. The frontend may show the fallback map when Mapbox is unavailable.

### 7. Incident image uploads are unavailable
Check that all three Cloudinary environment variables are configured correctly. Cloudinary is optional; other application functionality can run without it.

### 8. Python virtual environment is not activated
Activate the environment from the `ai_service/` directory:

```powershell
.\.venv\Scripts\Activate.ps1
```

Then install the requirements again if necessary:

```bash
python -m pip install -r requirements.txt
```

---

## Security Notes

- Never commit `.env` files, API keys, OAuth secrets, database credentials, or session secrets.
- Use a strong, randomly generated `SESSION_SECRET`.
- Keep the Mapbox browser token public-only (`pk.`); never expose secret tokens (`sk.`) in frontend code.
- Use a strong shared `AI_SERVICE_SECRET` to protect internal AI-service routes.
- Use HTTPS and secure production cookie settings when deploying.
- Configure production CORS origins, OAuth callback URLs, database access rules, and service URLs for the actual deployment environment.
- Do not treat frontend route visibility as an authorization boundary. Protected operations must be enforced by the backend.
- AI outputs are suggestions and must not be treated as confirmed facts or as a substitute for emergency services.

---

## License

No explicit open-source license is declared in the current project package metadata. Contact the project maintainers before redistributing or reusing the code.
