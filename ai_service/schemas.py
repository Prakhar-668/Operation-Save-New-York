from typing import List, Optional
from pydantic import BaseModel, Field

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=3000)
    category: Optional[str] = None


class ChatResponse(BaseModel):
    reply: str
    emergency: bool = False


class TriageRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5, max_length=5000)
    category: Optional[str] = None
    location: Optional[dict] = None


class TriageResponse(BaseModel):
    type: str
    severity: int = Field(..., ge=1, le=4)
    peopleAffected: int = Field(..., ge=0)
    recommendedTeam: str
    hazardFlags: List[str] = Field(default_factory=list)
    reason: str


class PriorityRequest(BaseModel):
    severity: int = Field(..., ge=1, le=4)
    peopleAffected: int = Field(..., ge=0)
    waitingMinutes: float = Field(..., ge=0)
    hazardFlags: List[str] = Field(default_factory=list)


class PriorityResponse(BaseModel):
    score: float
    priority: str
