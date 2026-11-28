with import <nixpkgs> { };

pkgs.mkShell {
	packages = [
		pkgs.nodejs_26
	];
}
