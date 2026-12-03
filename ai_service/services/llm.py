import os
import re
from pathlib import Path
from dotenv import load_dotenv
from groq import Groq

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")


def generate_response(system_prompt: str, user_prompt: str) -> str:
    api_key = os.getenv("GROQ_API_KEY")

    if not api_key or api_key == "your_groq_api_key_here":
        raise RuntimeError("Configure GROQ_API_KEY in ai_service/.env")

    client = Groq(api_key=api_key)

    response = client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt}
        ],
        temperature=0.2,
        max_tokens=1200
    )

    content = (response.choices[0].message.content or "").strip()
    return re.sub(r"<think>[\s\S]*?</think>", "", content, flags=re.IGNORECASE).strip()
