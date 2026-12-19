#!/bin/sh
# The desktop entry points change to the project folder before calling us.
fail() {
    printf '%s\n' "$1" >&2
    if [ -t 0 ]; then
        printf 'Press Return to close. ' >&2
        read -r answer
    fi
    exit 1
}

[ -f server.jl ] || fail "Extract the entire Fuselator folder and keep the launcher beside server.jl."
bin=${JULIA_EXE:-julia}
command -v "$bin" >/dev/null 2>&1 || fail "Install Julia from https://julialang.org/downloads/ or set JULIA_EXE to its full path."
printf '%s\n' 'Starting Fuselator. Keep this terminal open while you work.' \
    'The first launch may take several minutes to install Julia packages.'
"$bin" --project=. server.jl "$@"
case $? in
    0|130) exit 0 ;;
    *) fail "Fuselator stopped. See the message above." ;;
esac
