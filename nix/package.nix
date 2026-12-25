{
  lib,
  stdenv,
  stdenvNoCC,
  bun,
  makeWrapper,
  # Shown in the settings
  commit ? "",
  lastModified ? 0,
}:
let
  fs = lib.fileset;
  root = ../.;
  version = (lib.importJSON ../server/package.json).version;

  # Downloads the packages in bun.lock. When that file changes, these hashes have
  # to change too: set them to `lib.fakeHash`, run `nix build`, and copy the hash
  # that it says it got. With an old hash, the build uses the old packages.
  fetchModules =
    {
      name,
      flags ? "",
      hash,
    }:
    stdenvNoCC.mkDerivation {
      name = "flute-${name}-${version}";
      src = fs.toSource {
        inherit root;
        fileset = fs.unions [
          ../bun.lock
          ../package.json
          ../shared/package.json
          ../server/package.json
          ../client/package.json
        ];
      };
      nativeBuildInputs = [ bun ];
      impureEnvVars = lib.fetchers.proxyImpureEnvVars;
      buildPhase = ''
        export HOME=$TMPDIR BUN_INSTALL_CACHE_DIR=$TMPDIR/cache
        bun install --frozen-lockfile --ignore-scripts --no-progress ${flags}
        # A copy of Claude Code, 300 MB. The module uses the one from nixpkgs.
        rm -rf node_modules/@anthropic-ai/claude-agent-sdk-*
      '';
      installPhase = ''
        mkdir $out
        find . -name node_modules -prune -exec cp -r --parents {} $out \;
      '';
      # Would add store paths, which aren't allowed with a fixed hash
      dontFixup = true;
      outputHashMode = "recursive";
      outputHash = hash;
    };

  buildModules = fetchModules {
    name = "build-modules";
    hash = "sha256-FZxf1ykP8M2k/h69xhhCHqYYPt2n+awqzy9HZKMPMxE=";
  };
  runtimeModules = fetchModules {
    name = "runtime-modules";
    flags = "--production --filter server --filter shared";
    hash = "sha256-pvcJn8bhhQb/Wvtp9K34qrD5BAlfofL5H8BL1/DDUvU=";
  };
in
stdenv.mkDerivation {
  pname = "flute";
  inherit version;

  src = fs.toSource {
    inherit root;
    fileset = fs.unions [
      ../package.json
      ../tsconfig.base.json
      ../shared
      ../server
      ../client
    ];
  };

  nativeBuildInputs = [
    bun
    makeWrapper
  ];

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    export FLUTE_COMMIT=${lib.escapeShellArg commit}
    export FLUTE_DATE=$(date --utc --iso-8601=seconds --date=@${toString lastModified})
    cp -r ${buildModules}/. .
    chmod -R u+w .
    # `bun run build`, without the scripts' `#!/usr/bin/env node`
    pushd client
    bun --bun ../node_modules/.bin/tsc -b
    bun --bun ../node_modules/.bin/vite build
    popd
    runHook postBuild
  '';

  doCheck = true;
  checkPhase = ''
    runHook preCheck
    bun run test
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    app=$out/lib/flute
    mkdir -p $app/client $out/bin
    cp -r ${runtimeModules}/. $app
    chmod -R u+w $app
    cp package.json $app
    cp -r client/dist $app/client
    cp -r --parents shared/{package.json,src} server/{package.json,src,drizzle} $app
    find $app/{shared,server}/src -name '*.test.ts' -delete

    cli=$app/server/src/cli
    needsDatabase=': "''${DATABASE_FILE:?Set it to the database file}"'
    needsUploads=': "''${UPLOADS_DIR:?Set it to the folder for audio}"'
    makeWrapper ${lib.getExe bun} $out/bin/flute \
      --run "$needsDatabase" --run "$needsUploads" \
      --run "${lib.getExe bun} $cli/seed.ts" \
      --add-flags $app/server/src/index.ts
    makeWrapper ${lib.getExe bun} $out/bin/flute-user \
      --run "$needsDatabase" --add-flags $cli/user.ts
    makeWrapper ${lib.getExe bun} $out/bin/flute-import-postgres \
      --run "$needsDatabase" --add-flags $cli/import-postgres.ts
    runHook postInstall
  '';

  meta = {
    description = "Reading-based language learning app";
    homepage = "https://github.com/FernandoChu/Flute";
    license = lib.licenses.mit;
    mainProgram = "flute";
    platforms = [ "x86_64-linux" ];
  };
}
