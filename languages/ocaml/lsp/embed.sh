#!/usr/bin/env bash
# Compiles the language server (./dune), embedding the interfaces it types
# against:
#   embed.sh JS_OF_OCAML OCAMLFIND OCAML_WHERE CHECK_OBJS LIBRARIES.txt LSP.BC STUBS.JS OUT.JS
# The standard library's, QCheck's, Check's and the libraries' (one findlib
# name a line in LIBRARIES.txt) with everything those need. Each unit's .cmi
# and .cmti (which carries the doc comments hover shows); its .cmt only for a
# unit without a .cmti. The standard library's camlinternal* have no .cmti
# worth shipping. Embedded files take 2.5 times their size in the script.
set -euo pipefail
jsoo=$1 findlib=$2 where=$3 check=$4 libraries=$5 bytecode=$6 stubs=$7 out=$8
mapfile -t extra <"$libraries"
args=()
add() { args+=("--file=$1:/static/cmis/"); }
for f in "$where"/*.cmi "$where"/stdlib*.cmti; do add "$f"; done
for f in "$check"/check.cmi "$check"/check.cmti; do add "$f"; done
# Local dune libraries (OxCaml's `sources'): their object directories, in EMBED_LOCAL.
for dir in ${EMBED_LOCAL:-}; do
  for f in "$dir"/*.cmi "$dir"/*.cmti; do
    if [ -e "$f" ]; then add "$f"; fi
  done
  for f in "$dir"/*.cmt; do
    if [ -e "$f" ] && [ ! -e "${f}i" ]; then add "$f"; fi
  done
done
mapfile -t dirs < <("$findlib" query -recursive -format '%d' qcheck-core "${extra[@]}" | sort -u)
for dir in "${dirs[@]}"; do
  # The standard library's own subdirectories (unix, str, ...) hold theirs.
  for f in "$dir"/*.cmi "$dir"/*.cmti; do
    if [ -e "$f" ]; then add "$f"; fi
  done
  for f in "$dir"/*.cmt; do
    if [ -e "$f" ] && [ ! -e "${f}i" ]; then add "$f"; fi
  done
done
exec "$jsoo" --opt 3 --no-sourcemap --target-env=browser "${args[@]}" "$stubs" "$bytecode" -o "$out"
