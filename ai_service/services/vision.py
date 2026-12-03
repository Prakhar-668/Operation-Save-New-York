import os
import json
import re
from pathlib import Path

from dotenv import load_dotenv
from groq import Groq


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

VISION_MODEL = os.getenv(
    "GROQ_VISION_MODEL",
    "qwen/qwen3.8-27b"
)


def analyze_incident_image(
    image_url: str,
    description: str = "",
    category: str = ""
) -> dict:

    api_key = os.getenv("GROQ_API_KEY")

    if not api_key or api_key == "your_groq_api_key_here":
        raise RuntimeError("Configure GROQ_API_KEY in ai_service/.env")

    client = Groq(api_key=api_key)

    prompt = f"""
    Analyze this emergency incident image for response prioritization.

    Incident category: {category or "Unknown"}
    Incident description: {description or "Not provided"}

    Return ONLY valid JSON with these fields:
    {{
        "severity": 1,
        "severityLabel": "Low",
        "confidence": 0.0,
        "hazardFlags": [],
        "reason": "Brief explanation"
    }}

    Severity scale:
    1 = Low
    2 = Medium
    3 = High
    4 = Critical

    Rules:
    - Assess only what is visibly supported by the image.
    - Do not invent injuries, victims, or hidden hazards.
    - Do not claim that people are trapped unless visibly supported.
    - Confidence must be between 0 and 1.
    - Keep the reason concise.
    - If the image is unclear, mention this in the reason.
    """

    response = client.chat.completions.create(
        model=VISION_MODEL,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": prompt
                    },
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": image_url
                        }
                    }
                ]
            }
        ],
        temperature=0.2,
        max_completion_tokens=900,
        response_format={"type": "json_object"}
    )

    raw_result = response.choices[0].message.content

    if not raw_result:
        raise ValueError("Vision model returned an empty response")

    raw_result = re.sub(r"<think>[\s\S]*?</think>", "", raw_result.strip(), flags=re.IGNORECASE).strip()
    raw_result = re.sub(
        r"^```(?:json)?\s*|\s*```$",
        "",
        raw_result
    )

    result = json.loads(raw_result)

    severity = int(result["severity"])

    if severity not in [1, 2, 3, 4]:
        raise ValueError("Invalid severity returned by vision model")

    confidence = float(result["confidence"])

    if not 0 <= confidence <= 1:
        raise ValueError("Invalid confidence returned by vision model")

    return {
        "severity": severity,
        "severityLabel": result["severityLabel"],
        "confidence": confidence,
        "hazardFlags": result["hazardFlags"],
        "reason": result["reason"]
    }
