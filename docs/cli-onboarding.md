# Terminal setup

The `dmzbot` command runs inside the server's container, or from a script that talks to a server over HTTPS. It does not start a server, run a setup wizard or pair devices: the server is installed with `deploy/install.sh` ([Install for a company on a VM](deploy-vps.md)), and people use it in the browser.

## First owner

The installer creates the first owner for you. To do it by hand, or to give the owner a new password:

```sh
docker compose exec dmz dmzbot owner create --email owner@example.com
docker compose exec dmz dmzbot owner recover
```

Each prints a one-time link that opens in a browser, where the owner chooses a password. `owner create` refuses once the owner has signed in; use `owner recover` then.

## Check the server

```sh
docker compose exec dmz dmzbot doctor
```

`doctor` checks that the server answers and that an engine is ready. `dmzbot doctor --host` checks that a Linux machine can run a server, and `dmzbot doctor --data [--fix]` checks (and safely repairs) a data folder. `dmzbot --help` lists every command.

## Script tokens

Commands that act on bots, such as `dmzbot team apply` or `dmzbot run`, need a token:

1. In the web app, open **Your account**, turn on advanced mode, and create a token under **Script tokens**.
2. Pass it as `DMZBOT_TOKEN`, or save it in a file and use `--token-file FILE`.
3. Point the command at the server with `DMZBOT_URL` (or `--url`). Without either, the command talks to the server on this computer.

See [Run DmzBot from scripts and CI](headless-cli.md) for the commands, `--json` output and exit codes.

## Credentials

API keys entered in **Settings** are kept by the server in its data folder; keep that folder and its backups private (see [Install for a company on a VM](deploy-vps.md) for the daily encrypted backup). Treat a script token like a password: revoke it from **Your account** when a script no longer needs it.

For the server itself, see [self-hosting](self-hosting.md) and [the VPS guide](deploy-vps.md).
