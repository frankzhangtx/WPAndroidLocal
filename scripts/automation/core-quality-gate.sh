#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"
task_id="$1"
automation_require_queue_execution "$task_id"
contract="$(automation_contract_path "$task_id")"
evidence_dir="$(automation_evidence_path "$task_id")"
workspace_file="$(automation_workspace_path "$task_id")"
[[ "$(jq -r '.executionMode' "$contract")" == core ]] || automation_die "core contract required"
"$SCRIPT_DIR/scope-gate.sh" "$task_id" >/dev/null
set +e
node "$AUTOMATION_ROOT/automation/verification/core-execution.cjs" verify "$contract" "$AUTOMATION_CONFIG" "$AUTOMATION_ROOT" "$evidence_dir" green "${2:-}"
result=$?
set -e
if [[ "$result" -ne 0 ]]; then
    automation_warn "verification needs repair; inspect core-verification.json and its attempt log, correct the cause, then rerun within the original task budget"
    exit "$result"
fi
automation_recheck_project_profile "$task_id"
jq -n --arg taskId "$task_id" --arg head "$(git -C "$AUTOMATION_ROOT" rev-parse HEAD)" \
    --arg diffSha256 "$(automation_worktree_diff_sha)" --arg verifiedAt "$(automation_now)" \
    '{taskId:$taskId,head:$head,diffSha256:$diffSha256,verifiedAt:$verifiedAt,executionMode:"core",technicalAcceptance:"PASSED"}' \
    | automation_record_json "$evidence_dir/ready.json"
next=AWAITING_HUMAN
[[ "$(jq -r '.commitPolicy' "$workspace_file")" != autoCommit ]] || next=READY_TO_COMMIT
automation_transition_state "$task_id" CODING "$next" quality-gate "target compilation and every core test passed"
