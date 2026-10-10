"""Verify the saved Phase 6 packet by reconstructing it outside the repository.

This is coordination tooling, not a product test. It never applies a patch to
the checkout or modifies Git state. Run only once Sol freezes the candidate.
"""
import datetime
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COORD = ROOT / ".agent/importer"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read(name):
    return json.loads((COORD / name).read_text())


def main():
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    private = Path(tempfile.mkdtemp(prefix="vertsai-phase6-root-final-patch-", dir="/private/tmp"))
    packet = read("PHASE_6_FILES.json")
    allow = read("PHASE_6_ALLOWLIST.json")
    allowed = {x["path"] for x in allow["existing"] + allow["new"]}
    for authorization in COORD.glob("PHASE_6_MECHANICAL_*_AUTHORIZATION.json"):
        allowed.update(x["path"] for x in json.loads(authorization.read_text())["additional_existing_paths"])
    errors = []
    source_base = {x["path"]: x["sha256"] for x in read("PHASE_6_SOURCE_BASELINE.json")["files"]}
    new_authority = {x["path"] for x in allow["new"]}
    if len(packet["files"]) != packet["count"]:
        errors.append({"error": "declared packet count mismatch"})
    inputs = {
        str((COORD / name).relative_to(ROOT)): sha(COORD / name)
        for name in ["PHASE_6_FILES.json", "PHASE_6_FILES.diff", "PHASE_6_ARCHITECT_INPUTS_ROOT_BINDINGS.json"]
    }
    shutil.copyfile(COORD / "PHASE_6_FILES.diff", private / "packet.diff")
    shutil.copyfile(COORD / "PHASE_6_FILES.json", private / "packet.json")
    reconstructed = private / "reconstructed"
    reconstructed.mkdir()
    seen = set()
    for entry in packet["files"]:
        name = entry["path"]
        path = Path(name)
        if path.is_absolute() or ".." in path.parts or name not in allowed or name in seen:
            raise ValueError("Unsafe, duplicate or unauthorized packet path: " + name)
        seen.add(name)
        destination = reconstructed / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        if entry["kind"] == "existing":
            base = Path(entry["base"])
            if source_base.get(name) != entry["old"]:
                errors.append({"path": name, "error": "declared old differs from authoritative source baseline"})
            if sha(base) != entry["old"]:
                errors.append({"path": name, "error": "saved old bytes mismatch"})
            shutil.copyfile(base, destination)
        elif entry["kind"] != "new" or entry["old"] is not None or name not in new_authority:
            errors.append({"path": name, "error": "invalid packet kind/base"})
        if not (ROOT / path).is_file() or sha(ROOT / path) != entry["new"]:
            errors.append({"path": name, "error": "declared current bytes mismatch"})
    result = subprocess.run(["patch", "-p1", "-t", "-i", str(private / "packet.diff")], cwd=reconstructed, capture_output=True)
    (private / "patch.stdout").write_bytes(result.stdout)
    (private / "patch.stderr").write_bytes(result.stderr)
    if result.returncode:
        errors.append({"error": "private patch failed", "exit": result.returncode})
    files = []
    for entry in packet["files"]:
        target = reconstructed / entry["path"]
        actual = sha(target) if target.is_file() else None
        current = sha(ROOT / entry["path"])
        files.append({"path": entry["path"], "declared": entry["new"], "reconstructed": actual, "current": current})
        if actual != entry["new"] or current != entry["new"]:
            errors.append({"path": entry["path"], "error": "reconstruction/current hash mismatch"})
    architect = read("PHASE_6_ARCHITECT_INPUTS_ROOT_BINDINGS.json")
    for name, frozen in architect["frozen_architect_input_sha256"].items():
        if sha(ROOT / name) != frozen:
            errors.append({"path": name, "error": "frozen architect input mismatch"})
    case = read("PHASE_6_ACCOUNT_CASE_BINDING.json")
    frozen_case = b"\n".join(Path(case["original_backup"]).read_bytes().split(b"\n")[767:778])
    case_hash = hashlib.sha256(frozen_case).hexdigest()
    current_case_count = (ROOT / case["current_source"]).read_bytes().count(frozen_case)
    if len(frozen_case) != 507 or case_hash != case["case_sha256"] or current_case_count != 1:
        errors.append({"error": "frozen Account leaf mismatch"})
    account_sha = sha(ROOT / "lib/firestore/accounts.ts")
    if account_sha != case["Account_production_sha256"]:
        errors.append({"error": "Account production source mismatch"})
    for name, digest in inputs.items():
        if sha(ROOT / name) != digest:
            errors.append({"path": name, "error": "input drift during verification"})
    report = {
        "at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "status": "PASS" if not errors else "FAIL",
        "packet_status": packet["status"], "declared_count": packet["count"],
        "verified_count": len(files), "inputs": inputs,
        "private_workspace": str(private), "patch_exit": result.returncode,
        "patch_stdout_sha256": sha(private / "patch.stdout"),
        "patch_stderr_sha256": sha(private / "patch.stderr"),
        "files": files, "errors": errors,
        "frozen_architect_inputs_checked": len(architect["frozen_architect_input_sha256"]),
        "account_case": {"bytes": len(frozen_case), "sha256": case_hash, "current_occurrences": current_case_count, "production_sha256": account_sha},
        "repository_source_or_git_mutation": False,
        "note": "Exact patch reconstruction and source bindings only; independent acceptance remains Astra's responsibility."
    }
    destination = COORD / ("PHASE_6_ROOT_PACKET_VERIFICATION_" + stamp + ".json")
    destination.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"path": str(destination.relative_to(ROOT)), "status": report["status"], "files": len(files), "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
