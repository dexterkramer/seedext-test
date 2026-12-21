#!/bin/bash
# Compatible with the Bash shipped with macOS. Run as a script, never source it.
set +x
set -eu
cd "$(dirname "$0")/../.."
project=${1-seedext-openai}
if [[ ! $project =~ ^[a-z0-9][a-z0-9_-]*$ ]]; then
  echo 'Invalid Compose project name.' >&2
  exit 1
fi

trap 'unset SEEDEXT_OPENAI_KEY' EXIT
printf 'OpenAI API key (hidden): ' >&2
IFS= read -rs SEEDEXT_OPENAI_KEY
printf '\n' >&2
if [[ -z $SEEDEXT_OPENAI_KEY || $SEEDEXT_OPENAI_KEY =~ [[:space:]] ]]; then
  echo 'Enter a nonempty key without whitespace.' >&2
  exit 1
fi

export SEEDEXT_OPENAI_KEY
docker compose -p "$project" -f compose.yaml -f compose.openai.yaml up --build -d --wait
