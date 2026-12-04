# What a Rust crate built for WebAssembly needs so that its binary names no
# store path (docs/plan.md D74):
#
#   lib.rustRemapFlags { toolchain, cargoVendorDir }
#       Rustflags for `CARGO_BUILD_RUSTFLAGS', in the crate's and its
#       dependencies' build alike (cargo rebuilds dependencies whose flags
#       differ). rustc writes the path of each source file into a binary for
#       panic messages: the standard library's under the toolchain, a crate's
#       under the vendored sources. `--remap-path-prefix' rewrites both to a
#       fixed prefix, so a built directory does not hold a reference to the
#       toolchain (hundreds of MiB) or to the vendored crates.
#
# Pass the same `cargoVendorDir' to crane (`craneLib.vendorCargoDeps'), or crane
# vendors a second copy at another path.
{ ... }:
{
  config.flake.lib.rustRemapFlags =
    { toolchain, cargoVendorDir }:
    "--remap-path-prefix=${toolchain}=/rust-toolchain --remap-path-prefix=${cargoVendorDir}=/vendor";
}
