"""Independent read-only validation of the completed Phase 6 gate evidence."""
import datetime
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COORD = ROOT / ".agent/importer"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def binding(value):
    path = Path(value["path"])
    if not path.is_absolute():
        path = ROOT / path
    assert sha(path) == value["sha256"], str(path)
    return path


def main():
    proof_path = COORD / "PHASE_6_CORRECTION_VERIFICATION.json"
    verification = json.loads(proof_path.read_text())
    authority = json.loads((COORD / "PHASE_6_GATES.json").read_text())
    gates = verification["gates"]
    errors = []
    checked = []
    for name, expected in authority["gates"].items():
        if name not in gates:
            errors.append({"gate": name, "error": "missing exact gate evidence"})
            continue
        record = gates[name]
        if record["command"] != expected["command"]:
            errors.append({"gate": name, "error": "literal argv mismatch"})
        log = Path(record["log"])
        if sha(log) != record["log_sha256"]:
            errors.append({"gate": name, "error": "actual log hash mismatch"})
        raw = log.read_text()
        summary = {k: int(v) for k, v in re.findall(r"^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$", raw, re.M)}
        if summary != record.get("summary", {}):
            errors.append({"gate": name, "error": "actual summary mismatch"})
        if any(summary.get(k, 0) for k in ["cancelled", "skipped", "todo"]):
            errors.append({"gate": name, "error": "cancelled/skipped/todo controls"})
        full = name == "full"
        if record["exit_code"] != (1 if full else 0):
            errors.append({"gate": name, "error": "unexpected actual exit", "exit": record["exit_code"]})
        if summary.get("fail", 0) != (1 if full else 0):
            errors.append({"gate": name, "error": "unexpected failure count"})
        leaf_failures = []
        for match in re.finditer(r"^(\s*)not ok \d+ - (.+)$", raw, re.M):
            tail = raw[match.end():]
            yaml = tail.split("...", 1)[0]
            if re.search(r"\btype: 'test'", yaml):
                leaf_failures.append(match.group(2))
        if full and leaf_failures != ["prevents an Account deletion based on stale empty usage"]:
            errors.append({"gate": name, "error": "full sole leaf differs", "leaves": leaf_failures})
        start = datetime.datetime.fromisoformat(record["started_at"])
        finish = datetime.datetime.fromisoformat(record["finished_at"])
        if finish < start:
            errors.append({"gate": name, "error": "invalid command timestamps"})
        checked.append({"gate": name, "log": str(log), "sha256": sha(log), "summary": summary, "exit": record["exit_code"], "started_at": record["started_at"], "finished_at": record["finished_at"], "leaf_failures": leaf_failures})
    now = datetime.datetime.now(datetime.timezone.utc)
    report = {
        "at_utc": now.isoformat(), "status": "PASS" if not errors else "FAIL",
        "verification": {"path": str(proof_path.relative_to(ROOT)), "sha256": sha(proof_path)},
        "authority": {"path": ".agent/importer/PHASE_6_GATES.json", "sha256": sha(COORD / "PHASE_6_GATES.json")},
        "required": len(authority["gates"]), "checked": checked, "errors": errors,
        "note": "Literal argv, actual logs/counts/exits/time and full sole Account leaf only. Source-boundary, scope, consumer and Chrome proof are verified separately; this is not independent acceptance.",
        "root_repository_source_or_git_mutation": False,
    }
    target = COORD / ("PHASE_6_CORRECTION_ROOT_GATE_LOG_VERIFICATION_" + now.strftime("%Y%m%dT%H%M%S%fZ") + ".json")
    target.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"path": str(target.relative_to(ROOT)), "status": report["status"], "checked": len(checked), "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
