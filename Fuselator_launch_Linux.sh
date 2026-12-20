#!/bin/sh
CDPATH= cd -P -- "$(dirname "$0")" || exit 1
PATH="$PATH:$HOME/.juliaup/bin:$HOME/.local/bin:/usr/local/bin:/snap/bin"
export PATH
if [ -z "$JULIA_EXE" ] && ! command -v julia >/dev/null 2>&1; then
    for bin in /opt/julia*/bin/julia "$HOME"/julia*/bin/julia; do
        if [ -x "$bin" ]; then export JULIA_EXE="$bin"; fi
    done
fi
if [ ! -r ./src/launch.sh ]; then
    echo "Missing src/launch.sh. Extract the entire Fuselator folder. Press Return to close." >&2
    if [ -t 0 ]; then read -r answer; fi
    exit 1
fi
exec /bin/sh ./src/launch.sh "$@"
