from fastapi import APIRouter, HTTPException
from schemas import PriorityRequest, PriorityResponse
from services.priority import calculate_priority


router = APIRouter(
    prefix="/priority",
    tags=["Smart Priority Scoring"]
)


@router.post("/")
def get_priority(request: PriorityRequest):

    try:
        result = calculate_priority(
            severity=request.severity,
            people_affected=request.peopleAffected,
            waiting_minutes=request.waitingMinutes,
            hazard_flags=request.hazardFlags
        )

        return {
            "success": True,
            **result
        }

    except Exception as error:
        print(f"Priority calculation error: {error}")

        raise HTTPException(
            status_code=500,
            detail="Unable to calculate incident priority."
        )
