
from rapidfuzz import fuzz

def calculate_similarity(new_incident, existing):

    new_text = f"{new_incident.title} {new_incident.description}"
    old_text = f"{existing.title} {existing.description}"

    text_score = fuzz.token_set_ratio(
        new_text.lower(),
        old_text.lower()
    )

    if new_incident.location and existing.location:
        location_score = fuzz.ratio(
            new_incident.location.lower(),
            existing.location.lower()
        )
    else:
        location_score = 0

    if new_incident.category and existing.category:
        category_score = (
            100 if new_incident.category.lower()
            == existing.category.lower() else 0
        )
    else:
        category_score = 0

    if new_incident.location and existing.location:
        score = (
            0.70 * text_score
            + 0.20 * location_score
            + 0.10 * category_score
        )
    else:
        score = (
            0.85 * text_score
            + 0.15 * category_score
        )

    return round(score, 2)


def detect_duplicates(new_incident, existing_incidents):

    matches = []

    for existing in existing_incidents:

        score = calculate_similarity(
            new_incident,
            existing
        )

        matches.append({
            "incidentId": existing.incidentId,
            "title": existing.title,
            "similarity": score
        })

    matches.sort(
        key=lambda item: item["similarity"],
        reverse=True
    )

    best_match = matches[0] if matches else None

    if best_match and best_match["similarity"] >= 85:
        status = "Likely Duplicate"
        duplicate_detected = True

    elif best_match and best_match["similarity"] >= 70:
        status = "Possible Duplicate"
        duplicate_detected = False

    else:
        status = "New Incident"
        duplicate_detected = False

    return {
        "duplicateDetected": duplicate_detected,
        "status": status,
        "bestMatch": best_match,
        "matches": matches[:5]
    }
