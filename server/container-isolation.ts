// The isolation contract every desktop container is made with and checked against: its capabilities and its boundaries.

/** What supervisord needs to start each program as cua. */
const SUPERVISOR_CAPS = ["SETGID", "SETUID"];
/** apt and dpkg also need these to install a package as root (measured on Debian 12: without DAC_OVERRIDE every download fails). */
const PACKAGE_INSTALL_CAPS = ["CHOWN", "DAC_OVERRIDE", "FOWNER", "FSETID", ...SUPERVISOR_CAPS];
/** The only capability sets a hardened desktop may hold; one made with just SUPERVISOR_CAPS is sealed but cannot install packages. */
const HARDENED_CAP_SETS = [SUPERVISOR_CAPS, PACKAGE_INSTALL_CAPS];
export interface DockerHardeningConfig {
  Memory?: number;
  MemorySwap?: number;
  NanoCpus?: number;
  PidsLimit?: number | null;
  CapDrop?: string[] | null;
  CapAdd?: string[] | null;
  Privileged?: boolean;
  PidMode?: string;
  IpcMode?: string;
  UTSMode?: string;
  ShmSize?: number;
  Devices?: unknown[] | null;
  DeviceRequests?: unknown[] | null;
  SecurityOpt?: string[] | null;
  UsernsMode?: string;
  CgroupnsMode?: string;
  OomKillDisable?: boolean | null;
  AutoRemove?: boolean;
  RestartPolicy?: { Name?: string; MaximumRetryCount?: number };
}

function capSetKey(caps: string[] | null | undefined): string {
  return (caps ?? []).map((cap) => cap.toLowerCase().replace(/^cap_/, "")).sort().join(",");
}

function isHardenedCapSet(caps: string[] | null | undefined): boolean {
  const key = capSetKey(caps);
  return HARDENED_CAP_SETS.some((set) => capSetKey(set) === key);
}

export function desktopCapArgs(): string[] {
  return ["--cap-drop", "ALL", ...PACKAGE_INSTALL_CAPS.flatMap((cap) => ["--cap-add", cap])];
}

/** The restart policy is not part of it: a computer on its own server restarts with that server. */
export function dockerSecurityIsHardened(config: DockerHardeningConfig | undefined): boolean {
  if (!config) return false;
  const capDrop = (config.CapDrop ?? []).map((cap) => cap.toLowerCase());
  const unsafeSecurityOption = (config.SecurityOpt ?? []).some((option) => /(?:^|=)(?:unconfined|disable)$/i.test(option));
  return (
    capDrop.includes("all") &&
    isHardenedCapSet(config.CapAdd) &&
    config.Privileged === false &&
    !config.PidMode &&
    config.IpcMode === "private" &&
    !config.UTSMode &&
    (!config.Devices || config.Devices.length === 0) &&
    (!config.DeviceRequests || config.DeviceRequests.length === 0) &&
    !unsafeSecurityOption &&
    !config.UsernsMode &&
    config.CgroupnsMode === "private" &&
    config.AutoRemove !== true
  );
}
