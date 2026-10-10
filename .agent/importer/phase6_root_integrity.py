"""Read-only source/history inspection; writes only a fresh coordination report."""
import datetime
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COORDINATION = ROOT / ".agent/importer"


def digest(path):
    file = Path(path)
    return hashlib.sha256(file.read_bytes()).hexdigest() if file.is_file() else None


def read(name):
    return json.loads((COORDINATION / name).read_text())


def inspect():
    now = datetime.datetime.now(datetime.timezone.utc)
    allowlist = read("PHASE_6_ALLOWLIST.json")
    allowed = {item["path"] for item in allowlist["existing"] + allowlist["new"]}
    administrative_scope = []
    for authorization in COORDINATION.glob("PHASE_6_MECHANICAL_*_AUTHORIZATION.json"):
        supplement = json.loads(authorization.read_text())
        administrative_scope.append({"path": str(authorization.relative_to(ROOT)), "sha256": digest(authorization)})
        allowed.update(item["path"] for item in supplement.get("additional_existing_paths", []))
        allowed.update(item["path"] for item in supplement.get("additional_new_paths", []))
    baseline = read("PHASE_6_SOURCE_BASELINE.json")
    source_changes = [
        {"path": item["path"], "old_sha256": item["sha256"],
         "current_sha256": digest(ROOT / item["path"]),
         "allowed_path": item["path"] in allowed}
        for item in baseline["files"]
        if digest(ROOT / item["path"]) != item["sha256"]
    ]
    new_allowed_present = [
        {"path": item["path"], "sha256": digest(ROOT / item["path"])}
        for item in allowlist["new"] if (ROOT / item["path"]).is_file()
    ]
    known_paths = {item["path"] for item in baseline["files"]}
    inventory = subprocess.check_output(
        ["rg", "--files", "--hidden", "-g", "!.git/**", "-g", "!node_modules/**",
         "-g", "!.next/**", "-g", "!.agent/**", "-g", "!.agents/**",
         "-g", "!.codex/**", "-g", "!.aws/**"], cwd=ROOT, text=True,
    ).splitlines()
    source_additions = []
    for name in inventory:
        item = Path(name)
        safe = item.parts[0] in ["app", "components", "lib", "tests", "docs", "scripts", "hooks", "types"]
        safe = safe or len(item.parts) == 1 and (item.suffix in [".json", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".md", ".css"] or name == ".env.example")
        if safe and name not in known_paths and (ROOT / name).is_file() and not (ROOT / name).is_symlink():
            source_additions.append({"path": name, "sha256": digest(ROOT / name), "allowed_path": name in allowed})
    accepted = read("PHASE_6_BASELINE.json")
    protected_mismatches = [
        item["path"] for item in accepted["files"]
        if item["path"] not in allowed and digest(ROOT / item["path"]) != item["sha256"]
    ]
    history = read("PHASE_6_HISTORY_BASELINE.json")
    history_mismatches = [
        item["path"] for item in history["files"]
        if digest(ROOT / item["path"]) != item["sha256"]
    ]
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    staged = subprocess.check_output(["git", "diff", "--cached", "--name-status"], cwd=ROOT, text=True)
    report = {
        "version": 1, "at_utc": now.isoformat(), "HEAD": head, "staging": staged or "empty",
        "accepted_protected_count": sum(item["path"] not in allowed for item in accepted["files"]),
        "protected_mismatches": protected_mismatches,
        "history_checked": len(history["files"]), "history_mismatches": history_mismatches,
        "source_baseline_checked": len(baseline["files"]), "source_changes": source_changes,
        "administrative_scope": administrative_scope,
        "new_allowed_present": new_allowed_present, "source_additions": source_additions,
        "outside_allowed_deltas": [item for item in source_changes + source_additions if not item["allowed_path"]],
        "note": "Allowed delta does not imply correctness or ownership; external changes require attribution. No source/Git mutation.",
    }
    name = "PHASE_6_INTERIM_PRESERVATION_" + now.strftime("%Y%m%dT%H%M%S%fZ") + ".json"
    destination = COORDINATION / name
    destination.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"report": str(destination.relative_to(ROOT)), "HEAD": head,
                      "staging": staged or "empty", "source_changed": len(source_changes),
                      "new_allowed_present": len(new_allowed_present),
                      "outside_allowed_deltas": report["outside_allowed_deltas"],
                      "protected_mismatches": protected_mismatches,
                      "history_mismatches": history_mismatches}, indent=2))


if __name__ == "__main__":
    inspect()
