from typing import List, Optional
from fastapi import APIRouter
from pydantic import BaseModel, Field

from services.duplicate import detect_duplicates


router = APIRouter(
    prefix="/duplicate",
    tags=["Duplicate Incident Detection"]
)


class IncidentData(BaseModel):
    title: str = ""
    description: str = ""
    category: Optional[str] = None
    location: Optional[str] = None
    incidentId: Optional[str] = None


class DuplicateRequest(BaseModel):
    incident: IncidentData
    existingIncidents: List[IncidentData] = Field(default_factory=list)


@router.post("/")
def detect_duplicate(request: DuplicateRequest):

    result = detect_duplicates(
        new_incident=request.incident,
        existing_incidents=request.existingIncidents
    )

    return {
        "success": True,
        **result
    }
