#!/usr/bin/env bash
# Regenerate docs/api/endpoints.md — the API endpoint catalogue.
#
# The file is GENERATED: stamp + docs/api/endpoints-header.md (hand-maintained
# intro + frozen external-contracts table) + tables extracted from
# server/index.js mounts and server/routes/*.js route definitions.
# Never edit endpoints.md itself; edit the header or the routes, then rerun.
#
# Usage: scripts/build-endpoints.sh   (from the project root)

set -e
cd "$(dirname "$0")/.."

OUT=docs/api/endpoints.md
HDR=docs/api/endpoints-header.md
[ -f "$HDR" ] || { echo "error: missing $HDR" >&2; exit 2; }

{
  echo "<!-- GENERATED FILE — do not edit."
  echo "     Source: scripts/build-endpoints.sh + docs/api/endpoints-header.md."
  echo "     Route tables are extracted from server/index.js + server/routes/. -->"
  echo
  cat "$HDR"
  echo

  perl -e '
    my (%var2file, %var2mount);
    open IDX, "server/index.js" or die;
    while (<IDX>) {
      if (/const\s*\{([^}]+)\}\s*=\s*require\(\x27\.\/routes\/([a-z0-9-]+)\x27\)/) {
        $var2file{$_} = $2 for map { s/^\s+|\s+$//gr } split /,/, $1;
      } elsif (/const\s+(\w+)\s*=\s*require\(\x27\.\/routes\/([a-z0-9-]+)\x27\)/) {
        $var2file{$1} = $2;
      }
      $var2mount{$2} = $1 if /app\.use\(\x27(\/api\/[^\x27]+)\x27,\s*(\w+)\)/;
    }
    close IDX;
    # file -> mount prefixes (a file may serve several mounts, e.g. license-lookups)
    my %mounts;
    for my $v (keys %var2file) { push @{ $mounts{ $var2file{$v} } }, $var2mount{$v} if $var2mount{$v}; }
    # a routes file required inside another router inherits that router\x27s mount
    # (e.g. require("./auth-mfa")(router) inside auth.js)
    my %inherit;
    for my $rf (glob "server/routes/*.js") {
      open R, $rf or next; local $/; my $src = <R>; close R;
      while ($src =~ /require\(\x27\.\/([a-z0-9-]+)\x27\)/g) {
        my $child = $1;   # capture BEFORE the s/// below resets $1
        (my $parent = $rf) =~ s|server/routes/||; $parent =~ s|\.js$||;
        $inherit{$child} = $parent;
      }
    }
    for my $child (keys %inherit) {
      push @{ $mounts{$child} }, @{ $mounts{ $inherit{$child} } }
        if $mounts{ $inherit{$child} } && !$mounts{$child};
    }

    my %by;
    for my $rf (glob "server/routes/*.js") {
      open R, $rf or next; local $/; my $src = <R>; close R;
      (my $file = $rf) =~ s|server/routes/||; $file =~ s|\.js$||;
      while ($src =~ /\brouter\.(get|post|put|patch|delete)\(\s*([\x27"]([^\x27"]+)[\x27"])(.{0,300}?)\(\s*req\b/sg) {
        my ($m, $p, $mw) = (uc($1), $3, $4);
        my $a = $mw =~ /verifyHrddApiKey/ ? "hrddApiKey"
              : $mw =~ /verifyCrosschex\w*/ ? "crosschex*"
              : $mw =~ /authenticate/
                ? ($mw =~ /requireRole\(\.\.\.(\w+)/ ? "bearer+$1" : "bearer")
                : "public?";
        push @{ $by{$file} }, [ $m, $p, $a ];
      }
    }

    for my $file (sort keys %by) {
      my @ms = $mounts{$file} ? @{ $mounts{$file} } : ("(no app.use mount found — check index.js)");
      my $pre = join " and ", map { "`$_`" } @ms;
      print "### $pre  (`server/routes/$file.js`)\n\n";
      print "| Method | Path | Auth |\n|---|---|---|\n";
      my %seen;
      for (@{ $by{$file} }) {
        my ($m, $p, $a) = @$_;
        next if $seen{"$m $p $a"}++;
        print "| $m | `$p` | $a |\n";
      }
      print "\n";
    }
  '
} > "$OUT"

echo "wrote $OUT ($(grep -c '^###' "$OUT") sections)"
