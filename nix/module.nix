{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.flute;
  database = "${cfg.dataDir}/flute.db";
in
{
  options.services.flute = {
    enable = lib.mkEnableOption "Flute, a language learning app";

    package = lib.mkOption {
      type = lib.types.package;
      description = "The Flute package to use.";
    };

    host = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      description = ''
        Address to listen on. By default Flute can only be reached from this
        machine, through a reverse proxy with HTTPS.
      '';
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 3001;
      description = "Port to listen on.";
    };

    dataDir = lib.mkOption {
      type = lib.types.path;
      default = "/var/lib/flute";
      description = "Where the database (`flute.db`) and audio (`uploads`) are stored.";
    };

    encryptionKeyFile = lib.mkOption {
      # A string, because a path would be copied to the Nix store, which
      # everyone can read
      type = lib.types.str;
      example = "/run/secrets/flute";
      description = ''
        File with the key that the users' translation API keys are encrypted
        with. Only root needs to be able to read it. Without the same key, saved
        API keys can't be used anymore.
      '';
    };

    chat = {
      enable = lib.mkEnableOption ''
        chatting with Claude, paid with a Claude plan (Pro or Max) instead of an
        API key. This runs Claude Code, which isn't free software, so
        `nixpkgs.config` has to allow the package `claude-code`'';

      username = lib.mkOption {
        type = lib.types.str;
        example = "alice";
        description = "The only Flute account that can chat. It should belong to the owner of the plan.";
      };

      tokenFile = lib.mkOption {
        # A string, for the same reason as the encryption key
        type = lib.types.str;
        example = "/run/secrets/claude";
        description = ''
          File with the token that `claude setup-token` prints. Only root needs to
          be able to read it. It's valid for a year.
        '';
      };

      claudePackage = lib.mkOption {
        type = lib.types.package;
        default = pkgs.claude-code;
        defaultText = lib.literalExpression "pkgs.claude-code";
        description = "The Claude Code package to use.";
      };
    };

    memoryMax = lib.mkOption {
      type = lib.types.str;
      default = "1G";
      description = ''
        Memory limit. Flute is restarted when it needs more. It normally uses
        about 100 MB, but importing a large book can take 500 MB for a moment.
        Chatting needs 150 MB for each question that Claude is answering, up to
        450 MB.
      '';
    };

    environment = lib.mkOption {
      type = lib.types.attrsOf lib.types.str;
      default = { };
      example = {
        MONTHLY_TRANSLATION_CHARS_PER_USER = "100000";
      };
      description = "Other settings, listed in `.env.example`. Not for secrets.";
    };
  };

  config = lib.mkIf cfg.enable {
    users.users.flute = {
      isSystemUser = true;
      group = "flute";
    };
    users.groups.flute = { };

    systemd.tmpfiles.settings."10-flute".${cfg.dataDir}.d = {
      user = "flute";
      group = "flute";
      mode = "0700";
    };

    systemd.services.flute = {
      description = "Flute";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];

      environment = {
        DATABASE_FILE = database;
        UPLOADS_DIR = "${cfg.dataDir}/uploads";
        HOST = cfg.host;
        PORT = toString cfg.port;
        NODE_ENV = "production";
        ENCRYPTION_KEY_FILE = "%d/encryption-key";
        BUN_RUNTIME_TRANSPILER_CACHE_PATH = "0";
      }
      // lib.optionalAttrs cfg.chat.enable {
        CHAT_USERNAME = cfg.chat.username;
        CHAT_DIR = "${cfg.dataDir}/claude";
        CLAUDE_PATH = lib.getExe cfg.chat.claudePackage;
        CLAUDE_TOKEN_FILE = "%d/claude-token";
      }
      // cfg.environment;

      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        LoadCredential = [
          "encryption-key:${cfg.encryptionKeyFile}"
        ]
        ++ lib.optional cfg.chat.enable "claude-token:${cfg.chat.tokenFile}";
        User = "flute";
        Group = "flute";
        WorkingDirectory = cfg.dataDir;
        Restart = "on-failure";
        RestartSec = 5;
        MemoryMax = cfg.memoryMax;
        UMask = "0077";

        # It only needs the network and its own folder. MemoryDenyWriteExecute
        # is left out, because Bun compiles JavaScript while it runs.
        ReadWritePaths = [ cfg.dataDir ];
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        PrivateUsers = true;
        ProtectClock = true;
        ProtectControlGroups = true;
        ProtectHostname = true;
        ProtectKernelLogs = true;
        ProtectKernelModules = true;
        ProtectKernelTunables = true;
        ProtectProc = "invisible";
        NoNewPrivileges = true;
        CapabilityBoundingSet = "";
        LockPersonality = true;
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
          "AF_UNIX"
        ];
        RestrictNamespaces = true;
        RestrictRealtime = true;
        RestrictSUIDSGID = true;
        SystemCallArchitectures = "native";
        SystemCallFilter = [
          "@system-service"
          "~@privileged"
        ];
      };
    };

    environment.systemPackages = [
      (pkgs.writeShellScriptBin "flute-user" ''
        # Create a user, or change their password: sudo flute-user <username>
        if [ "$(id -u)" != 0 ]; then
          echo "Run this as root: sudo flute-user <username>" >&2
          exit 1
        fi
        cd ${lib.escapeShellArg cfg.dataDir}
        exec ${pkgs.util-linux}/bin/runuser -u flute -- ${pkgs.coreutils}/bin/env \
          DATABASE_FILE=${lib.escapeShellArg database} \
          ${cfg.package}/bin/flute-user "$@"
      '')
    ];
  };
}
