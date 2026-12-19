# Only CLI entry points include this file. Importing the server as a library
# must leave the caller's active project alone.
import Pkg
Pkg.activate(@__DIR__; io=devnull)
Pkg.instantiate()
