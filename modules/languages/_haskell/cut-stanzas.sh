# usage: cut.sh file.cabal : drop test-suite, benchmark, executable stanzas, then
# sublibraries nobody else names.
f="$1"
awk '/^[A-Za-z]/ { keep = !($0 ~ /^(test-suite|benchmark|executable|foreign-library)[ ]/ ) } keep' "$f" > "$f.1"
awk '
  { line[NR] = $0 }
  END {
    for (i = 1; i <= NR; i++) if (line[i] ~ /^library[ ]+[^ ]/) {
      name = line[i]; sub(/^library[ ]+/, "", name); sub(/[ ].*/, "", name); gsub(/\r/, "", name)
      n = 0
      for (j = 1; j <= NR; j++) if (j != i && index(line[j], name) > 0) n++
      if (n == 0) drop[i] = 1
    }
    keep = 1
    for (i = 1; i <= NR; i++) {
      if (line[i] ~ /^[A-Za-z]/) keep = !(i in drop)
      if (keep) print line[i]
    }
  }' "$f.1" > "$f.2"
mv "$f.2" "$f"
rm -f "$f.1"
