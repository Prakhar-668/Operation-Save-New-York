def calculate_priority(
    severity: int,
    people_affected: int,
    waiting_minutes: float,
    hazard_flags: list
) -> dict:

    # Normalize each factor to a 0-100 scale.

    severity_score = (severity / 4) * 100

    # 50 or more affected people reaches maximum score.
    people_score = min(people_affected / 50, 1) * 100

    # 120 minutes or more reaches maximum waiting score.
    waiting_score = min(waiting_minutes / 120, 1) * 100

    # Maximum hazard contribution for 3 or more hazards.
    hazard_count = len(set(hazard_flags))
    hazard_score = min(hazard_count / 3, 1) * 100

    # Weighted priority calculation.
    final_score = (
        0.40 * severity_score
        + 0.25 * people_score
        + 0.20 * waiting_score
        + 0.15 * hazard_score
    )

    final_score = round(final_score, 2)

    # Priority classification.
    if final_score >= 75:
        priority = "Urgent"
    elif final_score >= 50:
        priority = "High"
    elif final_score >= 25:
        priority = "Medium"
    else:
        priority = "Low"

    return {
        "score": final_score,
        "priority": priority,
        "breakdown": {
            "severity": round(severity_score, 2),
            "peopleAffected": round(people_score, 2),
            "waitingTime": round(waiting_score, 2),
            "hazards": round(hazard_score, 2)
        }
    }
