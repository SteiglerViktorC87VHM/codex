"""Produce the tracked authorization evidence matrix from the HTTP audit JSON."""

import csv
import json
import sys
from pathlib import Path


def main():
    report = json.loads(Path(sys.argv[1]).read_text())
    root = Path(__file__).resolve().parents[1]
    with (root / "coverage-acceptance/HTTP_PERMISSION_MATRIX.csv").open() as source:
        previous = {row["runtime_route"]: row for row in csv.DictReader(source)}

    actor_columns = (
        "owner", "platform_admin", "single_relevant_grant",
        "combined_relevant_grant", "unassigned", "revoked", "removed", "foreign_owner",
    )
    direct_statuses = ("guest", "invalid_session", "expired_session", "buyer")
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow((
        "route", "nest_handler", "declared_guards", "declared_roles", "declared_permission",
        *direct_statuses, *actor_columns, "historical_evidence", "unverified_dimensions",
    ))
    for policy in report["policies"]:
        route = policy["route"]
        current = report["results"].get(route, {})
        known = previous.get(route, {})
        dimensions = (
            "resource ownership and tenant boundaries; actor-specific side effects"
            if "JwtAuthGuard" in policy["guards"]
            else "route-specific admission; anonymous behavior; provider or resource constraints as applicable"
        )
        writer.writerow((
            route, policy["handler"], " | ".join(policy["guards"]),
            " | ".join(policy["roles"]), policy["permission"] or "",
            *(current.get(key, "") for key in direct_statuses),
            *(known.get(key, "") for key in actor_columns),
            known.get("actor_assertions_source", ""), dimensions,
        ))


if __name__ == "__main__":
    main()
