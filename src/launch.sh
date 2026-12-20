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

for file in server.jl setup.jl src/Preflight.jl Project.toml; do
    [ -r "$file" ] || fail "Missing $file. Extract the entire Fuselator folder and keep the launcher beside server.jl."
done
bin=${JULIA_EXE:-julia}
"$bin" --version >/dev/null 2>&1 ||
    fail "Could not run Julia. Install Julia 1.10 or later (1.x) from https://julialang.org/downloads/ or correct JULIA_EXE to point to its executable."
printf '%s\n' 'Checking Fuselator and its solvers. Keep this terminal open while you work.' \
    'The first launch may take several minutes to download and compile dependencies.'
"$bin" --startup-file=no --project=. server.jl "$@"
case $? in
    0|130) exit 0 ;;
    *) fail "Fuselator stopped. See the message above." ;;
esac
