{
  description = "Flute, a reading-based language learning app";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      flute = pkgs.callPackage ./nix/package.nix {
        commit = self.shortRev or self.dirtyShortRev or "";
        lastModified = self.lastModified or 0;
      };
    in
    {
      packages.${system} = {
        default = flute;
        inherit flute;
      };

      nixosModules.default = {
        imports = [ ./nix/module.nix ];
        services.flute.package = nixpkgs.lib.mkDefault flute;
      };

      # Starts Flute in a virtual machine: `nix flake check`
      checks.${system}.nixos = pkgs.testers.runNixOSTest (
        import ./nix/test.nix { module = self.nixosModules.default; }
      );

      devShells.${system}.default = pkgs.mkShell { packages = [ pkgs.bun ]; };
    };
}
