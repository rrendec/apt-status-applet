# APT Update Status (`apt-status@local`)

A lightweight, native Cinnamon desktop applet for Debian and Debian-based
systems that monitors pending APT upgrades without requiring PackageKit or
background daemons.

It inspects the local APT package cache (`apt-get -s dist-upgrade`) whenever the
system's periodic APT stamp file is updated, displays one of four severity
shield icons on the panel, and reports total and security ("critical") update
counts in a hover tooltip.

## Features

* **Zero extra daemons:** Relies solely on Debian's built-in `apt-daily.timer` /
  `apt-daily.service` and unprivileged `apt-get -s dist-upgrade` simulation.
* **Stamp-driven polling:** Checks `/var/lib/apt/periodic/update-stamp` every 10
  minutes (`POLL_INTERVAL_SECONDS = 600`) and only spawns `apt-get` when the
  stamp file's modification timestamp is newer than the last check (or when the
  applet is clicked).
* **Four visual states:**
  * **OK (`shield-ok`):** No pending upgrades.
  * **Updates available (`shield-warning`):** Non-security upgrades are available.
  * **Critical updates available (`shield-critical`):** One or more upgrades
    originate from a security repository.
  * **Error (`shield-error`):** `/var/lib/apt/periodic/update-stamp` is missing
    or unreadable, or `apt-get -s dist-upgrade` failed.
* **Tooltip summary:** Displays `APT: <total> update(s) available (<critical>
  critical update(s))` on hover.
* **Manual refresh:** Clicking the panel icon forces an immediate stamp check
  and `apt-get` query.

## How It Works

1. **Timestamp check:** On startup and every `POLL_INTERVAL_SECONDS` (default
   `600` seconds), the applet reads the modification timestamp (`time::modified` +
   `time::modified-usec`) of `/var/lib/apt/periodic/update-stamp` via GLib/GIO.
   * If the stamp file does not exist or cannot be read, the applet switches to
     the error icon and reports the missing file in the tooltip.
   * If the stamp's modification time has not advanced since the last successful
     query (and the check was not triggered by a click), the applet does
     nothing.
2. **Unprivileged simulation:** When a newer stamp is detected (or the user
   clicks the icon), the applet runs `LC_ALL=C /usr/bin/apt-get -s dist-upgrade`
   asynchronously via `Gio.Subprocess` so the Cinnamon UI thread is never blocked.
3. **Classification (`check_apt`-style):** The applet parses every line
   beginning with `Inst `:
   * Each `Inst ` line increments the **total** update count.
   * Each `Inst ` line whose parenthesized origin/suite metadata matches a security
     update (see code for exact regex) increments the **critical** update count.
4. **Icon resolution:** For each state (`shield-ok`, `shield-warning`,
   `shield-critical`, `shield-error`), the applet checks `icons/<name>.svg`,
   then `icons/<name>.png` inside the applet directory, falling back to the active
   icon theme via `set_applet_icon_name()`.

## Limitations & Prerequisites

* **Does not run `apt-get update`:** The applet never refreshes package lists
  over the network. You must have periodic cache updates enabled (for example
  via `apt-daily.timer` and `/etc/apt/apt.conf.d/10periodic` with
  `APT::Periodic::Update-Package-Lists "1";`) so
  `/var/lib/apt/periodic/update-stamp` is created and updated automatically.
* **No manual `apt update` detection:** Running `sudo apt update` manually in a
  terminal updates `/var/lib/apt/lists/` without touching
  `/var/lib/apt/periodic/update-stamp`. Click the applet icon to force a refresh
  after a manual `apt update` or `apt upgrade`.
* **Security classification heuristic:** Critical updates are identified
  strictly by matching `Debian-Security` or `security` in the package
  candidate's suite/origin string. Third-party repositories that publish security
  fixes without `security` in their suite or origin name will be counted under
  total updates rather than critical updates.
* **Read-only status indicator:** Clicking the applet re-checks status; it does
  not open a package list popup or launch a terminal upgrade command.

## Installation

### 1. Ensure `apt-daily` updates the stamp file

Verify that `apt-daily.timer` is enabled and configure APT periodic list updates
(for example in `/etc/apt/apt.conf.d/10periodic`):

```text
APT::Periodic::Update-Package-Lists "1";
```

Confirm that `/var/lib/apt/periodic/update-stamp` exists (or run `sudo systemctl
start apt-daily.service` once to initialize it).

### 2. Install the applet files

Place `metadata.json`, `applet.js`, and `icons` in
`~/.local/share/cinnamon/applets/apt-status@local/`:

```text
~/.local/share/cinnamon/applets/apt-status@local/
├── applet.js
├── metadata.json
├── README.md
└── icons/
    ├── shield-ok.svg
    ├── shield-warning.svg
    ├── shield-critical.svg
    └── shield-error.svg
```

### 3. Enable in Cinnamon

1. If Cinnamon was already running before the directory was created, reload it
   with **Alt+F2**, type **r**, and press **Enter**.
2. Open **System Settings -> Applets**.
3. Under the **Manage** tab, select **APT Update Status** and click **+** to add
   it to your panel.

## License & Icon Attribution

This repository is dedicated to the public domain under **CC0 1.0 Universal**
(see [LICENSE](LICENSE)).

The shield icons in `icons/` were obtained from
[SVG Repo](https://www.svgrepo.com/) under their Public Domain (`PD`) license.
Each icon in `icons/` is accompanied by a matching `.txt` file (such as
`shield-ok.txt`) recording its author, source URL, and license details.
