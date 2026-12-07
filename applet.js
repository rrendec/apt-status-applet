const Applet = imports.ui.applet;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Mainloop = imports.mainloop;

const POLL_INTERVAL_SECONDS = 600; // 10 minutes; checks stamp file first
const STAMP_FILE_PATH = "/var/lib/apt/periodic/update-stamp";

// Placeholder icon filenames inside ~/.local/share/cinnamon/applets/apt-status@local/icons/
// Supply shield-ok.svg (green), shield-updates.svg (amber), shield-critical.svg (red),
// and shield-error.svg (4th icon for missing stamp / error).
const ICON_OK = "shield-ok";
const ICON_UPDATES = "shield-warning";
const ICON_CRITICAL = "shield-critical";
const ICON_ERROR = "shield-error";

// Matches Debian security suites/origins on "Inst ..." lines from `apt-get -s dist-upgrade`
const CRITICAL_PATTERN = /\([^)]*(?:Debian-Security|security)[^)]*\)/i;

function compareStampMicros(a, b) {
    if (a.sec !== b.sec) {
        return a.sec < b.sec ? -1 : 1;
    }
    if (a.usec !== b.usec) {
        return a.usec < b.usec ? -1 : 1;
    }
    return 0;
}

class AptStatusApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panel_height, instance_id) {
        super(orientation, panel_height, instance_id);

        this._appletDir = metadata.path;
        this._pollTimerId = 0;
        this._running = false;
        this._lastQueriedStamp = null;

        this._setIcon(ICON_OK);
        this.set_applet_tooltip("Checking APT stamp...");

        this._tick(true);
        this._pollTimerId = Mainloop.timeout_add_seconds(
            POLL_INTERVAL_SECONDS,
            () => {
                this._tick(false);
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    _setIcon(baseName) {
        const svgPath = GLib.build_filenamev([this._appletDir, "icons", `${baseName}.svg`]);
        const pngPath = GLib.build_filenamev([this._appletDir, "icons", `${baseName}.png`]);

        if (GLib.file_test(svgPath, GLib.FileTest.EXISTS)) {
            this.set_applet_icon_path(svgPath);
        } else if (GLib.file_test(pngPath, GLib.FileTest.EXISTS)) {
            this.set_applet_icon_path(pngPath);
        } else {
            this.set_applet_icon_name(baseName);
        }
    }

    _readStampMicros() {
        const file = Gio.File.new_for_path(STAMP_FILE_PATH);
        try {
            const info = file.query_info(
                `${Gio.FILE_ATTRIBUTE_TIME_MODIFIED},${Gio.FILE_ATTRIBUTE_TIME_MODIFIED_USEC}`,
                Gio.FileQueryInfoFlags.NONE,
                null
            );
            const sec = info.get_attribute_uint64(Gio.FILE_ATTRIBUTE_TIME_MODIFIED);
            const usec = info.get_attribute_uint32(Gio.FILE_ATTRIBUTE_TIME_MODIFIED_USEC);
            return { sec, usec };
        } catch (err) {
            return null;
        }
    }

    _tick(forceQuery) {
        if (this._running) {
            return;
        }

        const currentStamp = this._readStampMicros();
        if (!currentStamp) {
            this._setIcon(ICON_ERROR);
            this.set_applet_tooltip(`APT error: ${STAMP_FILE_PATH} is missing or unreadable`);
            return;
        }

        const isNewer =
            this._lastQueriedStamp === null ||
            compareStampMicros(currentStamp, this._lastQueriedStamp) > 0;

        if (!forceQuery && !isNewer) {
            return;
        }

        this._runAptSimulation(currentStamp);
    }

    _parseAptSimulation(stdoutText) {
        let total = 0;
        let critical = 0;

        for (const line of stdoutText.split("\n")) {
            if (!line.startsWith("Inst ")) {
                continue;
            }
            total += 1;
            if (CRITICAL_PATTERN.test(line)) {
                critical += 1;
            }
        }

        return { total, critical };
    }

    _runAptSimulation(stampAtStart) {
        this._running = true;

        try {
            const launcher = new Gio.SubprocessLauncher({
                flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
            });
            launcher.setenv("LC_ALL", "C", true);

            const proc = launcher.spawnv([
                "/usr/bin/apt-get",
                "-s",
                "dist-upgrade",
            ]);

            proc.communicate_utf8_async(null, null, (source, res) => {
                this._running = false;
                try {
                    const [, stdout, stderr] = source.communicate_utf8_finish(res);
                    if (source.get_successful()) {
                        this._lastQueriedStamp = stampAtStart;
                        const { total, critical } = this._parseAptSimulation(stdout || "");
                        this._updateState(total, critical);
                    } else {
                        this._setIcon(ICON_ERROR);
                        this.set_applet_tooltip(`APT check failed: ${(stderr || "unknown error").trim()}`);
                    }
                } catch (err) {
                    this._setIcon(ICON_ERROR);
                    this.set_applet_tooltip(`APT check error: ${err.message}`);
                }
            });
        } catch (err) {
            this._running = false;
            this._setIcon(ICON_ERROR);
            this.set_applet_tooltip(`Failed to launch apt-get: ${err.message}`);
        }
    }

    _updateState(total, critical) {
        if (critical > 0) {
            this._setIcon(ICON_CRITICAL);
        } else if (total > 0) {
            this._setIcon(ICON_UPDATES);
        } else {
            this._setIcon(ICON_OK);
        }

        const pkgWord = total === 1 ? "update" : "updates";
        const critWord = critical === 1 ? "critical update" : "critical updates";
        this.set_applet_tooltip(`APT: ${total} ${pkgWord} available (${critical} ${critWord})`);
    }

    on_applet_clicked() {
        // Re-check stamp and re-query apt even if stamp hasn't changed
        this._tick(true);
    }

    on_applet_removed_from_panel() {
        if (this._pollTimerId > 0) {
            Mainloop.source_remove(this._pollTimerId);
            this._pollTimerId = 0;
        }
    }
}

function main(metadata, orientation, panel_height, instance_id) {
    return new AptStatusApplet(metadata, orientation, panel_height, instance_id);
}
