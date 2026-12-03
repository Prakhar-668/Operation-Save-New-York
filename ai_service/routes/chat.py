from fastapi import APIRouter, HTTPException
from schemas import ChatRequest, ChatResponse
from services.llm import generate_response

router = APIRouter(prefix="/chat", tags=["AI Emergency Chatbot"])


SYSTEM_PROMPT = """
You are the emergency response assistant for Operation Save New York.

Your job is to provide immediate, practical safety guidance to people
reporting emergencies.

Supported situations include:
- Fire and smoke
- Medical emergencies
- Road accidents
- Floods and natural disasters
- Crime and violence
- Gas leaks and hazardous materials
- Infrastructure damage

STRICT SAFETY RULES:

1. Prioritize human life and immediate safety.
2. For fire: advise evacuation, avoiding smoke, and not using elevators.
3. For medical emergencies: advise contacting emergency medical services
   and following instructions from qualified responders.
4. For violence or crime: advise moving to a safe location and contacting
   local emergency services.
5. For gas leaks: advise leaving the area, avoiding flames and electrical
   switches, and contacting emergency services from a safe location.
6. Never tell untrained people to enter dangerous areas, fight fires,
   handle hazardous materials, or perform dangerous rescues.
7. Never invent emergency phone numbers or claim that help has been dispatched.
8. If someone is in immediate danger, clearly tell them to contact local
   emergency services immediately.
9. Ask one short follow-up question when important information is missing.
10. Use simple, calm, concise language.

Respond in the same language as the user where possible.

Keep responses actionable and preferably under 150 words.
"""


@router.post("/", response_model=ChatResponse)
def emergency_chat(request: ChatRequest):

    try:
        user_prompt = f"""
Emergency category: {request.category or "Not specified"}

Reporter message:
{request.message}

Provide immediate safety instructions.
"""

        reply = generate_response(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt
        )

        return ChatResponse(
            reply=reply,
            emergency=True
        )

    except Exception as error:
        print(f"Emergency chatbot error: {error}")

        raise HTTPException(
            status_code=503,
            detail="Emergency AI assistant is temporarily unavailable. Contact local emergency services if anyone is in danger."
        )
