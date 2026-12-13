#!/usr/bin/env bash
# Sourced in admin.sh on an ephemeral GitHub runner using a simulated fnOS layout.
set -euo pipefail
jq -e '.[0].items[]|select(.field=="wizard_cb_projects")|.type=="checkbox" and (has("initValue")|not) and .options[0].value=="delete_defaults"' fpk/wizard/uninstall
mkdir -p "$HOME/.codebuddy"
touch "$HOME/.codebuddy/ci-preserve" "$HOME/Admin project/keep" "$project/.my-project"
sudo -u codebuddy -- ln -s "$HOME/Admin project" "$share/external"
run_app stop
run_hook uninstall_init UNINSTALL
run_hook uninstall_callback UNINSTALL
[[ ! -e "$personal" && -e "$HOME/.codebuddy/ci-preserve" && -f "$project/.my-project" && -e "$share/old-project" ]]
sudo test ! -e "$root/var/home"
sudo test ! -e "$root/var/administrator.json"
if codebuddy --version; then exit 1; fi
echo 'Default uninstall removed both installations and kept user projects.'
# Rebind without launching the CLI. Ensure only the dedicated checkbox can delete projects.
start_app
codebuddy --bind-admin
run_app stop
run_hook uninstall_init UNINSTALL
run_hook uninstall_callback UNINSTALL true
[[ -e "$project/.my-project" && -e "$share/old-project" ]]
start_app
codebuddy --bind-admin
run_app stop
run_hook uninstall_init UNINSTALL
sudo mv "$dest" "$root/removed"
run_hook uninstall_callback UNINSTALL delete_defaults
sudo mv "$root/removed" "$dest"
[[ ! -e "$personal" && ! -e "$project" && ! -e "$share" ]]
[[ -e "$HOME/.codebuddy/ci-preserve" && -e "$HOME/Admin project/keep" ]]
echo 'Explicit project removal worked with target removed. External link targets and personal credentials survived.'
# A replaced project path must not turn into permission to delete its new contents.
start_app
codebuddy --bind-admin
mv "$project" "$HOME/original"
ln -s "$HOME/Admin project" "$project"
run_app stop
run_hook uninstall_init UNINSTALL
run_hook uninstall_callback UNINSTALL '["delete_defaults"]'
[[ -L "$project" && -e "$HOME/Admin project/keep" ]]
trap - EXIT
echo 'Replaced project symlink preserved.'
