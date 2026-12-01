# 🚨 Operation: Save New York

### Emergency Incident Reporting, Prioritisation & Response Coordination Platform

## 📌 About the Project

**Operation: Save New York** is a web-based emergency incident management platform designed to improve coordination between citizens, emergency coordinators, and response teams.

The platform provides a centralised system for reporting emergencies, assessing incident priorities, assigning response teams, and monitoring incidents until resolution.

It aims to reduce communication gaps, improve incident visibility, and make emergency response operations more organised and efficient.

## 🎯 Problem Statement

Emergency situations often involve multiple reports, limited response resources, and poor coordination between reporting individuals and emergency response teams.

Traditional reporting methods can lead to:
- Delays in communicating emergency incidents.
- Difficulty identifying critical situations.
- Inefficient allocation of response teams.
- Lack of updates on incident progress.
- Limited visibility into ongoing emergency operations.

Operation: Save New York addresses these challenges through a unified incident reporting and response coordination platform.

## 💡 Key Features

- **Role-Based Authentication:** Separate access for Reporters, Coordinators, and Responders.
- **Emergency Reporting:** Submit incidents with descriptions, categories, and location details.
- **Incident Prioritisation:** Coordinators assess and assign priority levels to reported incidents.
- **Response Team Assignment:** Assign incidents to appropriate responders.
- **Incident Tracking:** Monitor incidents throughout their lifecycle.
- **Real-Time Notifications:** Notify relevant users about assignments and status updates.
- **Interactive Map:** Visualise reported incidents geographically.
- **Analytics Dashboard:** View incident statistics, priorities, and resolution information.

## 👥 User Roles

| Role | Responsibilities |
|---|---|
| Reporter | Submit emergency reports and track their status. |
| Coordinator | Review reports, assign priorities, allocate responders, and monitor incidents. |
| Responder | View assigned incidents and update their progress and resolution status. |

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React.js, Vite |
| Styling | Tailwind CSS |
| Frontend Routing | React Router |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, Mongoose |
| Authentication | Passport.js (Google OAuth 2.0 and Local Strategy) |
| Session Management | Express-session, Connect-Mongo |
| Real-Time Communication | Socket.IO |
| Maps | React Leaflet, OpenStreetMap |
| Data Visualisation | Recharts |
| API Communication | Axios |
| Version Control | Git, GitHub |

## 🏗️ Project Architecture

The application follows a client-server architecture with three major components:

**1. Frontend – React.js**
- Provides role-specific dashboards and user interfaces.
- Handles incident reporting and management.
- Displays maps, notifications, and analytics.
- Communicates with the backend through REST APIs.

**2. Backend – Node.js and Express.js**
- Handles authentication and authorisation.
- Manages incident creation, prioritisation, and assignment.
- Processes requests and coordinates application operations.
- Handles real-time communication using Socket.IO.

**3. Database – MongoDB**
- Stores user information and roles.
- Maintains incident reports and their details.
- Stores responder assignments and incident status.
- Supports persistent session storage through Connect-Mongo.

## 📂 Project Structure

The project follows a modular client-server folder structure to keep frontend and backend code organised and maintainable.

```text
operation-save-new-york/
│
├── client/
│   ├── public/
│   └── src/
│       ├── components/       # Reusable UI components
│       ├── pages/            # Application pages and dashboards
│       ├── context/          # Shared application state
│       └── services/         # API communication and services
│
├── server/
│   ├── config/               # Database and application configuration
│   ├── models/               # MongoDB schemas and models
│   ├── controllers/          # Request handling and business logic
│   ├── routes/               # API route definitions
│   ├── middleware/           # Authentication and authorisation
│   ├── utils/                # Helper functions
│   └── socket/               # Socket.IO configuration and events
│
├── .gitignore
└── README.md
```

*Note: This represents the planned project structure. Additional files and folders may be introduced as implementation progresses.*

## 🔐 Authentication & Authorisation

The application uses **Passport.js** with two authentication strategies:

- **Google OAuth 2.0 (`passport-google-oauth20`):** Used by Reporters to authenticate through their Google accounts.
- **Local Strategy (`passport-local`):** Used by Coordinators and Responders through provisioned login credentials.

**Session Management:**
- Express-session manages authenticated user sessions.
- Connect-Mongo stores sessions persistently in MongoDB.
- Role-based authorisation restricts access to role-specific features and operations.

Users cannot assign themselves privileged roles during registration.

## 🔄 Application Workflow

```text
           REPORTER
               |
               v
      Submit Incident Report
               |
               v
       Incident Management
               |
               v
          COORDINATOR
               |
        Review Incident
               |
        Assign Priority
               |
       Assign Responder
               |
               v
           RESPONDER
               |
       View Assigned Task
               |
       Update Progress
               |
               v
       Incident Resolution
               |
               v
     Coordinator Monitoring
```

## ⚙️ Installation & Setup

### Prerequisites

Ensure that the following are installed:

- Node.js (LTS version recommended)
- npm
- Git
- MongoDB Atlas account

### 1. Clone the Repository

```bash
git clone <YOUR_REPOSITORY_URL>
cd operation-save-new-york
```

### 2. Install Dependencies

Install frontend dependencies:

```bash
cd client
npm install
```

Install backend dependencies:

```bash
cd ../server
npm install
```

### 3. Configure Environment Variables

Create a `.env` file inside the `server` directory.

```env
PORT=5000

MONGODB_URI=your_mongodb_connection_string

SESSION_SECRET=your_session_secret

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

CLIENT_URL=http://localhost:5173
```

Configure the Google OAuth credentials and authorised callback URL in the Google Cloud Console.

### 4. Start the Backend

From the server directory:

```bash
npm run dev
```

### 5. Start the Frontend

Open another terminal:

```bash
cd client
npm run dev
```

Open the application in your browser:

```text
http://localhost:5173
```

*Note: The commands assume the corresponding development scripts are configured in the respective package.json files. Environment variable names and OAuth callback configuration should match the final implementation.*

## 🚀 Usage

1. Open the application and sign in using the appropriate authentication method.
2. Reporters can submit emergency incidents with the required information.
3. Coordinators can review incoming incidents, assess their priority, and assign responders.
4. Responders can view assigned incidents and update their progress.
5. Coordinators can monitor incident updates and track resolution.

## 🤝 Contributing

Contributions are welcome!

To contribute to this project:

1. Fork the repository.
2. Create a new branch for your changes.
3. Implement your feature or bug fix.
4. Test your changes.
5. Commit your changes with a descriptive message.
6. Submit a Pull Request explaining your contribution.

Please maintain readable code, follow the existing project structure, and avoid committing sensitive information such as API keys, passwords, and `.env` files.

## ⚠️ Disclaimer

Operation: Save New York is an academic project developed to demonstrate emergency incident reporting and response coordination. It is a prototype and is not intended to replace official emergency services or function as a real-world emergency response system.

## 📄 License

License details will be added once a project license is selected.
