#!/bin/sh
# Dev loop against the n8n containers (v2 and v3) from docker-compose.yml:
# start the containers, rebuild dist/ on every source change, and after each
# successful compile tell n8n to reload the custom node.
#
# Note: tsc only compiles .ts files. After adding or changing icons run
# `npm run build` once so the static files are copied into dist/.
set -e
cd "$(dirname "$0")/.."

docker compose up -d
echo "n8n v2: https://n8n-v2.orb.local"
echo "n8n v3: https://n8n-v3.orb.local"

npx tsc --watch --preserveWatchOutput | while IFS= read -r line; do
	printf '%s\n' "$line"
	case "$line" in
		*"Found 0 errors"*)
			for port in 5678 5679; do
				if curl -sf -X POST "http://localhost:$port/rest/dev/reload" >/dev/null; then
					echo "→ n8n on port $port reloaded the node (refresh the editor page)"
				else
					echo "→ reload on port $port failed – is the container running? (docker compose ps)"
				fi
			done
			;;
	esac
done
