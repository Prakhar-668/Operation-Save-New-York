
import hmac
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

from routes.chat import router as chat_router
from routes.triage import router as triage_router
from routes.priority import router as priority_router
from routes.duplicate import router as duplicate_router
from routes.severity import router as severity_router


def verify_internal_secret(
    x_ai_service_secret: str | None = Header(default=None),
):
    expected = (os.getenv("AI_SERVICE_SECRET") or "").strip()
    if expected and (
        not x_ai_service_secret
        or not hmac.compare_digest(x_ai_service_secret, expected)
    ):
        raise HTTPException(status_code=401, detail="Unauthorized internal AI request")


app = FastAPI(
    title="Operation Save New York - AI Service",
    description="AI-powered emergency response and incident analysis",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5000",
        "http://127.0.0.1:5000",
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

protected_deps = [Depends(verify_internal_secret)]

# Register AI endpoints (authenticated internally via shared secret when configured)
app.include_router(chat_router, dependencies=protected_deps)
app.include_router(triage_router, dependencies=protected_deps)
app.include_router(priority_router, dependencies=protected_deps)
app.include_router(duplicate_router, dependencies=protected_deps)
app.include_router(severity_router, dependencies=protected_deps)


@app.get("/")
def root():
    return {
        "success": True,
        "service": "Operation Save New York AI",
        "message": "AI service is running",
    }


@app.get("/health")
def health():
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    groq_configured = bool(api_key and api_key != "your_groq_api_key_here")
    return {
        "success": True,
        "status": "healthy",
        "groqConfigured": groq_configured,
    }
