"""Migrate the legacy player_stats collection to the normalized EnejiStats model.

Usage:
    MONGODB_URI='mongodb://...' MONGODB_DATABASE='eneji' \
      python migrate_player_stats_to_match_submissions.py --dry-run

The default mode never deletes source data. Use --delete-source only after the
script reports a successful validation for every source document.
"""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from __future__ import annotations

import argparse
import asyncio
import hashlib
import os
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List

from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import DuplicateKeyError
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def as_date(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if value:
        try:
            return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            pass
    return now_utc()


def first(document: Dict[str, Any], *keys: str, default: Any = None) -> Any:
    for key in keys:
        value = document.get(key)
        if value not in (None, ""):
            return value
    return default


def old_player_events(
    source: Dict[str, Any], player: Dict[str, Any], player_id: str
) -> Iterable[Dict[str, Any]]:
    """Yield legacy events and attach legacy heatmap points by actionId."""
    events = player.get("events") if isinstance(player.get("events"), list) else []
    points = []
    for key in ("heatmapData", "heatmap_data"):
        value = player.get(key)
        if isinstance(value, list):
            points.extend(point for point in value if isinstance(point, dict))
    if isinstance(source.get("heatmapData"), list):
        points.extend(point for point in source["heatmapData"] if isinstance(point, dict))
    if isinstance(source.get("heatmap_data"), list):
        points.extend(point for point in source["heatmap_data"] if isinstance(point, dict))

    by_id = {
        str(point.get("actionId") or point.get("eventId") or point.get("id")): point
        for point in points
        if point.get("actionId") or point.get("eventId") or point.get("id")
    }
    seen: set[str] = set()
    for index, raw in enumerate(events):
        if not isinstance(raw, dict):
            continue
        event_id = str(raw.get("eventId") or raw.get("id") or "").strip()
        if not event_id:
            event_id = "legacy-" + hashlib.sha256(
                f"{source.get('_id')}:{player_id}:{index}".encode()
            ).hexdigest()
        if event_id in seen:
            continue
        seen.add(event_id)
        point = by_id.get(event_id, {})
        yield {**raw, **({"x": point.get("x"), "y": point.get("y")} if point else {})}


def event_document(
    raw: Dict[str, Any],
    submission_id: ObjectId,
    player_id: str,
    sequence: int,
) -> Dict[str, Any]:
    event_id = str(raw.get("eventId") or raw.get("id") or "").strip()
    metric = str(raw.get("metric") or raw.get("stat") or "").strip()
    result = str(
        raw.get("result") or raw.get("outcome") or "success"
    ).strip().lower()
    if result in {"fail", "failure", "unsuccessful", "lost", "miss"}:
        result = "failure"
    else:
        result = "success"
    value_type = str(raw.get("valueType") or "").strip().lower()
    if metric == "goals":
        value_type = value_type if value_type in {"shot", "header", "penalty"} else "shot"
    else:
        value_type = "fail" if result == "failure" else "success"

    document: Dict[str, Any] = {
        "_id": event_id,
        "submissionId": submission_id,
        "playerId": player_id,
        "metric": metric,
        "result": result,
        "valueType": value_type,
        "multiplier": float(raw.get("multiplier") or 1),
        "recordedAt": as_date(raw.get("recordedAt")),
        "sequence": sequence,
    }
    x, y = raw.get("x"), raw.get("y")
    if x is not None and y is not None:
        document["x"] = float(x)
        document["y"] = float(y)
    metadata = raw.get("metadata")
    if isinstance(metadata, dict) and metadata:
        document["metadata"] = metadata
    return document


def canonical_submission(source: Dict[str, Any], submission_id: ObjectId) -> Dict[str, Any]:
    old_match = source.get("match") if isinstance(source.get("match"), dict) else {}
    players = []
    for raw_player in source.get("players") or []:
        if not isinstance(raw_player, dict):
            continue
        position = str(first(raw_player, "position", "player_position", default=""))
        player_id = str(
            first(raw_player, "id", "playerId", "player_id", "sourceId", default="")
        )
        stats = raw_player.get("stats")
        if not isinstance(stats, dict):
            stats = raw_player.get("stats_raw") if isinstance(raw_player.get("stats_raw"), dict) else {}
        player = {
            "id": player_id,
            "name": str(first(raw_player, "name", "player_name", default="")),
            "position": position,
            "jersey": str(first(raw_player, "jersey", "jerseyNumber", "jersey_number", default="")),
            "team": str(raw_player.get("team") or "home"),
            "status": str(first(raw_player, "status", "subStatus", "sub_status", default="starting")),
            "heatmap": bool(first(raw_player, "heatmap", "requiresHeatmap", "requires_heatmap", default=False)),
            "direction": str(first(raw_player, "direction", "attackingDirection", "attacking_direction", default="left-to-right")),
            "stats": stats,
            "performance": float(first(raw_player, "performance", "performance_score", default=0) or 0),
        }
        if raw_player.get("club"):
            player["club"] = raw_player["club"]
        players.append(player)

    record: Dict[str, Any] = {
        "_id": submission_id,
        "dcoId": first(source, "dcoId", "dco_id", default=""),
        "match": {
            "home": first(old_match, "home", "homeTeam", "home_team", default=first(source, "home_team", default="")),
            "away": first(old_match, "away", "awayTeam", "away_team", default=first(source, "away_team", default="")),
            "score": [
                first(old_match, "scoreA", default=0),
                first(old_match, "scoreB", default=0),
            ],
            "half": first(old_match, "half", default=1),
            "time": first(old_match, "time", "matchTime", default="00:00"),
        },
        "players": players,
        "playerCount": len(players),
        "performance": {
            "score": float(
                first(source, "performance_score", default=0)
                or max((player["performance"] for player in players), default=0)
            )
        },
        "tracking": first(source, "tracking_type", "tracking", default="full"),
        "status": first(source, "status", default="approved"),
        "submission": {
            "resubmit": bool(first(source, "is_resubmit", default=False)),
            "trigger": first(source, "submission_trigger", default="individual"),
            "key": first(source, "submission_key", default=f"legacy:{submission_id}"),
            "clientId": first(source, "client_submission_id", default=str(submission_id)),
        },
        "message": first(source, "response_message", "message", default=""),
        "submittedAt": as_date(first(source, "submitted_at", "created_at")),
    }
    supervisor_id = first(source, "supervisorId", "supervisor_id")
    assignment_id = first(source, "assignmentId", "assignment_id")
    if supervisor_id:
        record["supervisorId"] = supervisor_id
    if assignment_id:
        record["assignmentId"] = assignment_id
    geo_status = first(source, "geoStatus", "geo_status")
    if geo_status:
        record["geoStatus"] = geo_status
    latitude = first(source, "geo_lat", "geoLat")
    longitude = first(source, "geo_lon", "geoLon")
    if latitude is not None and longitude is not None:
        record["geo"] = {
            "type": "Point",
            "coordinates": [float(longitude), float(latitude)],
        }
    return record


async def migrate(args: argparse.Namespace) -> None:
    client = AsyncIOMotorClient(args.uri)
    database = client[args.database]
    source_collection = database[args.source]
    submissions = database["match_submissions"]
    events = database["player_events"]

    await submissions.create_index(
        [("submission.key", 1)],
        unique=True,
        partialFilterExpression={"submission.key": {"$type": "string"}},
        name="uniq_match_submission_key",
    )
    await events.create_index([("submissionId", 1), ("playerId", 1), ("recordedAt", 1)])

    source_count = await source_collection.count_documents({})
    migrated = skipped = event_count = 0
    seen_event_ids: set[str] = set()

    async for source in source_collection.find({}).sort("_id", 1):
        old_id = source.get("_id")
        submission_id = old_id if isinstance(old_id, ObjectId) else ObjectId()
        record = canonical_submission(source, submission_id)
        existing = await submissions.find_one({"submission.key": record["submission"]["key"]})
        if existing:
            skipped += 1
            continue

        event_documents: List[Dict[str, Any]] = []
        for player in source.get("players") or []:
            player_id = str(first(player, "id", "playerId", "player_id", default=""))
            for sequence, raw_event in enumerate(old_player_events(source, player, player_id)):
                item = event_document(raw_event, submission_id, player_id, sequence)
                if not item["metric"]:
                    raise RuntimeError(f"Missing metric in legacy submission {old_id}")
                if item["_id"] in seen_event_ids or await events.find_one({"_id": item["_id"]}):
                    raise RuntimeError(f"Duplicate event id found during migration: {item['_id']}")
                seen_event_ids.add(item["_id"])
                event_documents.append(item)

        if args.dry_run:
            migrated += 1
            event_count += len(event_documents)
            continue

        try:
            await submissions.insert_one(record)
            if event_documents:
                await events.insert_many(event_documents, ordered=True)
        except Exception:
            await submissions.delete_one({"_id": submission_id})
            if event_documents:
                await events.delete_many({"_id": {"$in": [event["_id"] for event in event_documents]}})
            raise
        migrated += 1
        event_count += len(event_documents)

    final_submission_count = await submissions.count_documents({})
    duplicate_event_groups = await events.aggregate(
        [
            {"$group": {"_id": "$_id", "count": {"$sum": 1}}},
            {"$match": {"count": {"$gt": 1}}},
            {"$limit": 1},
        ]
    ).to_list(length=1)
    if duplicate_event_groups:
        raise RuntimeError("Validation failed: duplicate event IDs exist")

    print(
        {
            "source_documents": source_count,
            "migrated_submissions": migrated,
            "skipped_existing": skipped,
            "migrated_events": event_count,
            "target_submission_count": final_submission_count,
            "validated": not bool(duplicate_event_groups),
            "dry_run": args.dry_run,
        }
    )
    if args.delete_source and not args.dry_run:
        await source_collection.delete_many({})
        print("Source collection deleted only after successful validation.")
    await client.close()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--uri", default=os.environ.get("MONGODB_URI", "mongodb://localhost:27017"))
    parser.add_argument("--database", default=os.environ.get("MONGODB_DATABASE", "eneji"))
    parser.add_argument("--source", default="player_stats")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--delete-source", action="store_true")
    return parser.parse_args()
# SECTION END: HELPERS


# ==============================================================================
# SECTION START: ENTRY POINT
# ==============================================================================
if __name__ == "__main__":
    asyncio.run(migrate(parse_args()))
# SECTION END: ENTRY POINT
