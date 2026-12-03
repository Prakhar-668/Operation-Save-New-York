import json
import re
from fastapi import APIRouter, HTTPException

from schemas import TriageRequest, TriageResponse
from services.llm import generate_response


router = APIRouter(prefix="/triage", tags=["AI Triage"])


SYSTEM_PROMPT = """
You are an expert emergency incident triage assistant for
Operation Save New York.

Analyze the reporter's incident description and return a structured
emergency triage assessment.

Allowed incident types:
Fire, Medical, Crime, Traffic, Natural Disaster,
Infrastructure, Hazmat, Other.

Allowed recommended teams:
Fire, Medical, Police, Rescue, Hazmat, Utility, General.

Severity scale:
1 = Low: Minor issue, no immediate threat to life.
2 = Medium: Moderate incident, limited risk.
3 = High: Serious incident, significant danger or possible injuries.
4 = Critical: Immediate threat to life, major emergency or multiple
people potentially in danger.

Rules:
1. Estimate people affected conservatively.
2. If the number is unknown, provide a reasonable estimate based
   only on the available description. Do not claim it is confirmed.
3. Never invent injuries, deaths, or facts.
4. Identify relevant hazards explicitly.
5. Recommend the most suitable response team.
6. Use the provided category as a hint, not as unquestionable truth.
7. If information is insufficient, use conservative estimates.
8. Return ONLY valid JSON. Do not use Markdown or code fences.

Required JSON format:
{
    "type": "Fire",
    "severity": 4,
    "peopleAffected": 10,
    "recommendedTeam": "Fire",
    "hazardFlags": ["Heavy smoke", "Possible structural damage"],
    "reason": "A large fire with heavy smoke may threaten occupants."
}
"""


def extract_json(text: str) -> dict:
    text = text.strip()

    # Remove Markdown code fences if the model adds them.
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)

    return json.loads(text)


@router.post("/", response_model=TriageResponse)
def analyze_incident(request: TriageRequest):

    try:
        user_prompt = f"""
Incident title: {request.title}

Reporter description:
{request.description}

Reporter-provided category:
{request.category or "Not specified"}

Incident location:
{json.dumps(request.location) if request.location else "Not specified"}

Analyze this incident and return the required JSON assessment.
"""

        result = generate_response(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt
        )

        data = extract_json(result)

        # Validate and normalize the model output.
        return TriageResponse(
            type=data["type"],
            severity=int(data["severity"]),
            peopleAffected=max(0, int(data["peopleAffected"])),
            recommendedTeam=data["recommendedTeam"],
            hazardFlags=data.get("hazardFlags", []),
            reason=data["reason"]
        )

    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as error:
        print(f"Triage response parsing error: {error}")

        raise HTTPException(
            status_code=502,
            detail="AI returned an invalid triage assessment. Please retry."
        )

    except Exception as error:
        print(f"Triage error: {error}")

        raise HTTPException(
            status_code=503,
            detail="AI triage service is temporarily unavailable."
        )
