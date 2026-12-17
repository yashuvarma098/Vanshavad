"""
utils/relations.py   (NEW FILE)
───────────────────────────────
Shared relation rules used by the members routes and the tree layout.

Convention used everywhere in the database:
    member A has an entry {member_id: B, relation_type: T}
    means:  "A is T of B"

    Example: Rohit has {member_id: Arvind, relation_type: "Son"}
             → Rohit is Son of Arvind.
"""

# Relations that can only be a male / only a female person
MALE_ONLY   = {"Son", "Father", "Brother", "Grandfather", "Grandson", "Uncle", "Nephew"}
FEMALE_ONLY = {"Daughter", "Mother", "Sister", "Grandmother", "Granddaughter", "Aunt", "Niece"}

CHILD_TYPES  = {"Son", "Daughter"}      # "A is Son of B"    → B is A's parent
PARENT_TYPES = {"Father", "Mother"}     # "A is Father of B" → A is B's parent


def gender_conflict(relation: str, gender: str):
    """
    Returns an error message if the person's gender contradicts the relation
    (e.g. a 'Father' who is Female). Gender 'Other' is always accepted.
    Returns None when everything is fine.
    """
    if gender == "Female" and relation in MALE_ONLY:
        return f"A {relation} must be Male. Change the gender or choose another relation."
    if gender == "Male" and relation in FEMALE_ONLY:
        return f"A {relation} must be Female. Change the gender or choose another relation."
    return None


def reverse_relation(relation: str, owner_gender: str) -> str:
    """
    Given  "A is <relation> of B"  returns what B is of A.
    `owner_gender` is B's gender (B is the one who receives the reverse entry).

    The OLD code always answered "Father" for Son/Daughter and "Son" for
    Mother — so a mother was stored as a "Father". That is fixed here.
    """
    female = owner_gender == "Female"
    if relation in ("Son", "Daughter"):
        return "Mother" if female else "Father"
    if relation in ("Father", "Mother"):
        return "Daughter" if female else "Son"
    if relation == "Spouse":
        return "Spouse"
    if relation in ("Brother", "Sister"):
        return "Sister" if female else "Brother"
    if relation in ("Grandfather", "Grandmother"):
        return "Granddaughter" if female else "Grandson"
    if relation in ("Grandson", "Granddaughter"):
        return "Grandmother" if female else "Grandfather"
    if relation in ("Uncle", "Aunt"):
        return "Niece" if female else "Nephew"
    if relation in ("Nephew", "Niece"):
        return "Aunt" if female else "Uncle"
    return relation