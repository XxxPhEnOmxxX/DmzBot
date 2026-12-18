import { describe, expect, it } from "vitest";

import { desktopCapArgs, dockerSecurityIsHardened, type DockerHardeningConfig } from "./container-isolation.ts";

const PACKAGE_INSTALL_CAPS = ["CAP_CHOWN", "CAP_DAC_OVERRIDE", "CAP_FOWNER", "CAP_FSETID", "CAP_SETGID", "CAP_SETUID"];
const hardened: DockerHardeningConfig = {
  CapDrop: ["ALL"], CapAdd: PACKAGE_INSTALL_CAPS, SecurityOpt: [], Privileged: false, IpcMode: "private",
  CgroupnsMode: "private", RestartPolicy: { Name: "unless-stopped" },
};

describe("dockerSecurityIsHardened", () => {
  it("accepts exactly the supervisor caps or the package-install caps, and nothing between or beyond", () => {
    for (const [caps, accepted] of [
      [["CAP_SETUID", "CAP_SETGID"], true],
      [PACKAGE_INSTALL_CAPS, true],
      [["CAP_SETUID", "CAP_SETGID", "CAP_CHOWN"], false],
      [[...PACKAGE_INSTALL_CAPS, "CAP_SYS_ADMIN"], false],
      [[...PACKAGE_INSTALL_CAPS, "CAP_SETFCAP"], false],
      [["CAP_SETUID"], false],
    ] as const) {
      expect(dockerSecurityIsHardened({ ...hardened, CapAdd: [...caps] }), caps.join(",")).toBe(accepted);
    }
  });

  it("makes a desktop with the capability set it accepts", () => {
    const args = desktopCapArgs();
    expect(args.slice(0, 2)).toEqual(["--cap-drop", "ALL"]);
    const added = args.slice(2).filter((_, index) => index % 2 === 1);
    expect(dockerSecurityIsHardened({ ...hardened, CapAdd: added })).toBe(true);
  });

  it.each([
    { Privileged: true },
    { PidMode: "host" },
    { IpcMode: "host" },
    { UTSMode: "host" },
    { UsernsMode: "host" },
    { CgroupnsMode: "host" },
    { CapDrop: [] },
    { Devices: [{}] },
    { DeviceRequests: [{}] },
    { SecurityOpt: ["seccomp=unconfined"] },
    { AutoRemove: true },
  ] as DockerHardeningConfig[])("refuses %j", (change) => {
    expect(dockerSecurityIsHardened({ ...hardened, ...change })).toBe(false);
  });

  it("accepts operator-selected resources", () => {
    expect(dockerSecurityIsHardened({ ...hardened, Memory: 0, MemorySwap: -1, NanoCpus: 0, PidsLimit: -1, ShmSize: 64 * 1024 ** 2 })).toBe(true);
  });
});
