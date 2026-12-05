# What a project that uses this flake needs (docs/plan.md D70; a root module):
#
#   lib.mkLanguageModule { id; package; }
#       The flake-parts module a language project exports (its
#       `flakeModules.default'): a site that imports it, and this flake's
#       module, gets the language as `playgrounds.languages.<id>'. `package' is
#       a package, `pkgs: package', or `{ <system> = package; }'.
#   lib.checkFlakeModule pkgs { module; id; }
#       A derivation that evaluates a site importing `module', and runs the
#       conformance kit on the package it gets as language `id'. The check a
#       language project adds, so that a module that stops working fails
#       there and not on a site.
#   lib.npmOverrides pkgs
#       `{ packageSourceOverrides; env; }' for nixpkgs' `importNpmLock':
#       the npm package `code-playgrounds' from `packages.npm', installed as a
#       copy (`npm_config_install_links'), which a store link would break:
#       its imports would find no node_modules. A site's lock names the
#       package `file:.playgrounds' (docs/guide.md).
#   lib.npmWorkersOverrides pkgs
#       The same with `packages.npm-workers' (D77): the package name
#       `code-playgrounds' with only `/protocol' and `/worker'. For the
#       node_modules a language's workers are built with, so that a change to
#       the element, the Solid components or the stylesheet leaves the language
#       package as it was (and its place in a binary cache). Anything else
#       that imports the framework (the conformance kit, a site) uses
#       `npmOverrides'.
#   lib.npmWorkerOverrides pkgs
#       The scoped packages alone (D82): `@code-playgrounds/protocol' and
#       `/worker' from `packages.npm-protocol' and `npm-worker', the node_modules
#       a language's workers are built with once they import those names
#       (`npmWorkersOverrides' stays until then). `npmOverrides' installs them
#       too, for the full package's own imports.
#   lib.mkNodeModules pkgs { npmRoot; }
#       node_modules for a site, built with those: `npmRoot' holds the
#       site's package.json and package-lock.json.
{
  inputs,
  lib,
  withSystem,
  ...
}:
let
  self = inputs.self;

  scopedOverrides = config: {
    "node_modules/@code-playgrounds/protocol" = config.packages.npm-protocol;
    "node_modules/@code-playgrounds/worker" = config.packages.npm-worker;
  };

  overridesWith =
    attr: pkgs:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      {
        packageSourceOverrides = {
          "node_modules/code-playgrounds" = config.packages.${attr};
        }
        # The scoped packages the full one imports by name (D82), taken from the
        # store like it; an entry the site's lock lacks is ignored.
        // lib.optionalAttrs (attr == "npm") (scopedOverrides config);
        env.npm_config_install_links = "true";
      }
    );
  npmOverrides = overridesWith "npm";
  npmWorkersOverrides = overridesWith "npm-workers";
  # The scoped protocol and worker packages alone (D82).
  npmWorkerOverrides =
    pkgs:
    withSystem pkgs.stdenv.hostPlatform.system (
      { config, ... }:
      {
        packageSourceOverrides = scopedOverrides config;
        env.npm_config_install_links = "true";
      }
    );

  mkNodeModules =
    pkgs:
    { npmRoot }:
    let
      overrides = npmOverrides pkgs;
    in
    # buildNodeModules takes no packageSourceOverrides: its npmDeps is
    # replaced by an importNpmLock that has them.
    pkgs.importNpmLock.buildNodeModules {
      inherit npmRoot;
      nodejs = pkgs.nodejs_24;
      derivationArgs = {
        npmDeps = pkgs.importNpmLock {
          inherit npmRoot;
          inherit (overrides) packageSourceOverrides;
        };
        inherit (overrides) env;
      };
    };

  mkLanguageModule =
    { id, package }:
    {
      key = "playgrounds/language/${id}";
      imports = [ self.flakeModules.default ];
      perSystem =
        { pkgs, system, ... }:
        {
          playgrounds.languages.${id}.package =
            if lib.isFunction package then
              package pkgs
            else if lib.isDerivation package then
              package
            else
              package.${system};
        };
    };

  checkFlakeModule =
    pkgs:
    { module, id }:
    let
      system = pkgs.stdenv.hostPlatform.system;
      site =
        inputs.flake-parts.lib.mkFlake
          {
            inputs = {
              inherit (inputs) nixpkgs flake-parts;
              self = {
                outPath = ./.;
                inputs = { };
              };
            };
          }
          {
            debug = true;
            systems = [ system ];
            imports = [ module ];
            perSystem._module.args.pkgs = pkgs;
          };
      package =
        site.allSystems.${system}.playgrounds.languagePackages.${id}
          or (throw "playgrounds: a site importing the module gets no language ${id}");
    in
    self.lib.checkLanguage pkgs package { };
in
{
  config.flake.lib = {
    inherit
      npmOverrides
      npmWorkersOverrides
      npmWorkerOverrides
      mkNodeModules
      mkLanguageModule
      checkFlakeModule
      ;
  };
}
