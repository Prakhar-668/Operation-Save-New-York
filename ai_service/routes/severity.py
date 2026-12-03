
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, HttpUrl
from typing import Optional

from services.vision import analyze_incident_image


router = APIRouter(
    prefix="/severity",
    tags=["Image-based Severity Assessment"]
)


class SeverityRequest(BaseModel):
    imageUrl: HttpUrl
    description: Optional[str] = Field(default="", max_length=3000)
    category: Optional[str] = Field(default="", max_length=100)


@router.post("/")
def assess_severity(request: SeverityRequest):

    try:
        result = analyze_incident_image(
            image_url=str(request.imageUrl),
            description=request.description or "",
            category=request.category or ""
        )

        return {
            "success": True,
            **result
        }

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Image severity analysis failed: {str(e)}"
        )
