
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.chat import router as chat_router
from routes.triage import router as triage_router
from routes.priority import router as priority_router
from routes.duplicate import router as duplicate_router
from routes.severity import router as severity_router


app = FastAPI(
    title="Operation Save New York - AI Service",
    description="AI-powered emergency response and incident analysis",
    version="1.0.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5000",
        "http://127.0.0.1:5000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Register AI endpoints
app.include_router(chat_router)
app.include_router(triage_router)
app.include_router(priority_router)
app.include_router(duplicate_router)
app.include_router(severity_router)

@app.get("/")
def root():
    return {
        "success": True,
        "service": "Operation Save New York AI",
        "message": "AI service is running"
    }


@app.get("/health")
def health():
    return {
        "success": True,
        "status": "healthy"
    }
