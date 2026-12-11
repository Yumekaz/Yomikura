"""Write a bounded lifecycle journal summary without retaining paths or DPAPI evidence."""
import argparse
import json
import sqlite3
from contextlib import closing
from pathlib import Path

KINDS = {"install", "update", "uninstall", "reset"}
OUTCOMES = {"pending", "complete", "rolled-back", "failed"}
STEPS = {"app", "uninstaller", "registration", "remove-app", "remove-uninstaller"}
LIMIT = 250


def summarize(database):
    if not database.is_file():
        return {"status": "NOT RUN", "reason": "Lifecycle catalog is absent."}
    try:
        # Open read-only and omit every domain field with paths or sealed evidence.
        # A hot journal which needs recovery is reported without opening read/write.
        with closing(sqlite3.connect(database.resolve().as_uri() + "?mode=ro",
                                     uri=True, timeout=1)) as connection:
            connection.execute("PRAGMA trusted_schema = OFF")
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version != 1:
                return {"status": "BLOCKED", "schema": version}
            count = connection.execute("SELECT count(*) FROM operations").fetchone()[0]
            operations = connection.execute(
                "SELECT id, kind, state FROM operations ORDER BY id LIMIT ?", (LIMIT,)
            ).fetchall()
            steps = connection.execute(
                "SELECT operation_id, name, verified FROM operation_steps "
                "ORDER BY operation_id, name LIMIT ?", (LIMIT,)
            ).fetchall()
            return {
                "status": "PASS", "schema": version, "totalOperations": count, "entryLimit": LIMIT,
                "operations": [
                    {"id": int(identifier), "kind": kind if kind in KINDS else "unknown",
                     "state": state if state in OUTCOMES else "unknown"}
                    for identifier, kind, state in operations
                ],
                "steps": [
                    {"operationId": int(identifier), "name": name if name in STEPS else "unknown",
                     "verified": verified == 1}
                    for identifier, name, verified in steps
                ],
            }
    except (sqlite3.Error, OSError, ValueError, TypeError, OverflowError):
        return {"status": "BLOCKED", "reason": "Catalog could not be inspected read-only."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    # An evidence collector must never overwrite the input database or an old report.
    with args.output.open("x", encoding="utf-8") as report:
        json.dump(summarize(args.catalog), report, indent=2)
        report.write("\n")


if __name__ == "__main__":
    main()
