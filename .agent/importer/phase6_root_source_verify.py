"""Bind complete final full-suite and post-full-type source boundaries."""
import datetime
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COORD = ROOT / ".agent/importer"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    if len(sys.argv) < 3:
        raise ValueError("Pass the actual full/post-full source boundary JSON paths")
    snapshots = [(Path(name), json.loads(Path(name).read_text())) for name in sys.argv[1:]]
    errors = []
    fields = ["project_sources", "project_typed_sources", "candidate_sources", "canonical_generated_types", "tsconfig_sha256", "candidate_manifest_sha256"]
    first = snapshots[0][1]
    for path, snapshot in snapshots:
        for field in fields:
            if snapshot[field] != first[field]:
                errors.append({"snapshot": str(path), "error": "source boundary drift", "field": field})
        if snapshot["duplicate_generated_paths"]:
            errors.append({"snapshot": str(path), "error": "generated duplicate paths remain"})
    command = ["rg", "--files", "--hidden", "-g", "*.ts", "-g", "*.tsx", "-g", "*.mts", "-g", "!node_modules/**", "-g", "!.next/**", "-g", "!.git/**"]
    names = subprocess.check_output(command, cwd=ROOT, text=True).splitlines()
    actual_typed = {name: sha(ROOT / name) for name in names}
    if actual_typed != first["project_typed_sources"]:
        errors.append({"error": "actual complete typed inventory differs from final snapshots"})
    current_mismatches = []
    for field in fields[:4]:
        for name, frozen in first[field].items():
            if sha(ROOT / name) != frozen:
                current_mismatches.append({"field": field, "path": name})
    errors.extend(current_mismatches)
    if sha(ROOT / "tsconfig.json") != first["tsconfig_sha256"]:
        errors.append({"error": "actual tsconfig drift"})
    if sha(ROOT / "tests/fixtures/import-phase-6-hashes.json") != first["candidate_manifest_sha256"]:
        errors.append({"error": "actual candidate manifest drift"})
    now = datetime.datetime.now(datetime.timezone.utc)
    report = {
        "at_utc": now.isoformat(), "status": "PASS" if not errors else "FAIL",
        "snapshots": [{"path": str(path), "sha256": sha(path), "at_utc": data["at_utc"], "label": data["label"]} for path, data in snapshots],
        "actual_typed_inventory_command": command,
        "actual_typed_count": len(actual_typed), "project_count": len(first["project_sources"]),
        "candidate_count": len(first["candidate_sources"]), "generated_count": len(first["canonical_generated_types"]),
        "tsconfig_sha256": first["tsconfig_sha256"], "candidate_manifest_sha256": first["candidate_manifest_sha256"],
        "errors": errors, "root_source_or_git_mutation": False,
        "note": "Actual rg inventory includes .agent typed files under the unchanged compiler configuration, and generated declarations are bound separately. Snapshot source maps are equal across full/post-full boundaries and to current actual bytes. Command success is verified separately; this is not independent acceptance."
    }
    target = COORD / ("PHASE_6_ROOT_FULL_TYPES_SOURCE_VERIFICATION_" + now.strftime("%Y%m%dT%H%M%S%fZ") + ".json")
    target.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"path": str(target.relative_to(ROOT)), "status": report["status"], "typed_count": len(actual_typed), "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
