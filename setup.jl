# Only CLI entry points include this file. Importing the server as a library
# must leave the caller's active project alone.
import Pkg
Pkg.activate(@__DIR__; io=devnull)
# Load only the packages needed by the selected entry point. Pkg still
# installs any missing sources and binary artifacts before that happens.
Pkg.instantiate(;allow_autoprecomp=false)
