{ module }:
{
  name = "flute";

  nodes.machine =
    { pkgs, ... }:
    {
      imports = [ module ];
      services.flute = {
        enable = true;
        encryptionKeyFile = "/etc/flute-key";
      };
      environment.etc."flute-key" = {
        text = "test-key";
        mode = "0400";
      };
      # As it would be used: behind a reverse proxy with HTTPS
      services.caddy = {
        enable = true;
        virtualHosts."https://flute.test".extraConfig = ''
          tls internal
          reverse_proxy 127.0.0.1:3001
        '';
      };
      networking.hosts."127.0.0.1" = [ "flute.test" ];
      environment.systemPackages = [ pkgs.sqlite ];
    };

  testScript = ''
    import json

    curl = "curl --fail --silent --show-error --insecure --cookie /tmp/jar "
    api = "https://flute.test/api"

    def post(path, data):
        body = json.dumps(data)
        return json.loads(machine.succeed(
            f"{curl} --json '{body}' {api}{path}"
        ))["data"]

    machine.wait_for_unit("flute.service")
    machine.wait_for_unit("caddy.service")
    machine.wait_for_open_port(3001, "127.0.0.1")
    machine.wait_for_open_port(443)

    with subtest("the app is served"):
        assert "<title>Flute" in machine.succeed(f"{curl} https://flute.test/")
        assert "Dutch" in machine.succeed(f"{curl} {api}/languages")

    with subtest("it can't be reached without the proxy"):
        address = machine.succeed("hostname -I").split()[0]
        assert not address.startswith("127."), address
        machine.fail(f"curl --max-time 5 http://{address}:3001/api/health")

    with subtest("accounts are created on the server"):
        password = "correct horse battery"
        create = f"printf '%s\\n%s\\n' '{password}' '{password}' | flute-user tess"
        machine.succeed(create)
        machine.fail(f"su -s /bin/sh nobody -c \"{create}\"")
        machine.succeed(
            f"{curl} --cookie-jar /tmp/jar --json "
            f"'{json.dumps({'username': 'tess', 'password': password})}' {api}/auth/login"
        )
        assert "#HttpOnly_flute.test\tFALSE\t/\tTRUE" in machine.succeed("cat /tmp/jar")

    with subtest("data and API keys survive a restart"):
        languages = json.loads(machine.succeed(f"{curl} {api}/languages"))["data"]
        dutch = next(l["id"] for l in languages if l["code"] == "nl")
        post("/collections", {"title": "Boek", "sourceLanguageId": dutch, "targetLanguageId": 1})
        post("/settings/api-keys", {"provider": "google", "apiKey": "my-secret-key"})
        machine.succeed("systemctl restart flute")
        machine.wait_for_open_port(3001, "127.0.0.1")
        assert "Boek" in machine.succeed(f"{curl} {api}/collections")

    with subtest("secrets stay secret"):
        machine.fail("grep -r my-secret-key /var/lib/flute")
        machine.fail("tr '\\0' '\\n' < /proc/$(systemctl show -P MainPID flute)/environ | grep test-key")
        machine.fail("su -s /bin/sh nobody -c 'ls /var/lib/flute'")
        machine.succeed("test $(stat -c %a /var/lib/flute/flute.db) = 600")

    machine.log(machine.succeed("systemd-analyze security flute.service --no-pager | tail -1"))
    machine.log("memory: " + machine.succeed("systemctl show -P MemoryCurrent flute"))
    machine.log(machine.succeed("journalctl -u flute --no-pager | tail -20"))
  '';
}
