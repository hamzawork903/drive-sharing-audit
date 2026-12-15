import { describe, expect, it } from "vitest";

import { classifyFile, classifySharedDrive, isCoverageDegraded } from "../src/core/classify.js";
import type { Finding, DirectorySnapshot } from "../src/core/types.js";
import {
  NOW,
  OUTSIDE,
  TENANT,
  TENANT_ALIAS,
  anyonePermission,
  directory,
  domainPermission,
  file,
  inherited,
  permission,
  sharedDrive,
  sharedDriveFile,
  userPermission,
} from "./fixtures/synthetic.js";

const opts = { now: NOW };

function only(findings: Finding[]): Finding {
  expect(findings).toHaveLength(1);
  return findings[0]!;
}

describe("public access", () => {
  it("flags anyone-with-the-link as high", () => {
    const f = only(classifyFile(file({ permissions: [anyonePermission("reader", false)] }), directory, opts));
    expect(f.category).toBe("public-link");
    expect(f.severity).toBe("high");
    expect(f.writable).toBe(false);
  });

  it("flags discoverable public files as critical", () => {
    const f = only(classifyFile(file({ permissions: [anyonePermission("reader", true)] }), directory, opts));
    expect(f.category).toBe("public-discoverable");
    expect(f.severity).toBe("critical");
  });

  it("escalates a public link that also grants edit rights", () => {
    const f = only(classifyFile(file({ permissions: [anyonePermission("writer", false)] }), directory, opts));
    expect(f.category).toBe("public-link");
    expect(f.severity).toBe("critical");
    expect(f.writable).toBe(true);
  });

  it("treats a missing allowFileDiscovery as link-only, not discoverable", () => {
    // The field is absent unless asked for in the API fields mask. Defaulting
    // the other way would invent critical findings out of a bad field mask.
    const f = only(
      classifyFile(file({ permissions: [permission("anyone", "reader")] }), directory, opts),
    );
    expect(f.category).toBe("public-link");
  });
});

describe("published to the web", () => {
  it("flags a published-view permission open to anyone", () => {
    const f = only(
      classifyFile(
        file({ permissions: [permission("anyone", "reader", { view: "published" })] }),
        directory,
        opts,
      ),
    );
    expect(f.category).toBe("published-web");
    expect(f.severity).toBe("high");
  });

  it("flags a domain-restricted publish at a lower severity", () => {
    const f = only(
      classifyFile(
        file({ permissions: [permission("domain", "reader", { domain: TENANT, view: "published" })] }),
        directory,
        opts,
      ),
    );
    expect(f.category).toBe("published-web");
    expect(f.severity).toBe("medium");
  });
});

describe("domain grants", () => {
  it("ignores a grant to the tenant's own domain", () => {
    expect(classifyFile(file({ permissions: [domainPermission(TENANT)] }), directory, opts)).toEqual([]);
  });

  it("ignores a grant to a secondary domain of the tenant", () => {
    expect(
      classifyFile(file({ permissions: [domainPermission(TENANT_ALIAS)] }), directory, opts),
    ).toEqual([]);
  });

  it("flags a grant to an outside domain", () => {
    const f = only(classifyFile(file({ permissions: [domainPermission(OUTSIDE)] }), directory, opts));
    expect(f.category).toBe("external-domain");
    expect(f.severity).toBe("medium");
    expect(f.grantee).toBe(OUTSIDE);
  });

  it("escalates an outside domain grant that is also discoverable", () => {
    const f = only(
      classifyFile(file({ permissions: [domainPermission(OUTSIDE, "reader", true)] }), directory, opts),
    );
    expect(f.severity).toBe("high");
  });

  it("escalates an outside domain grant with edit rights", () => {
    const f = only(
      classifyFile(file({ permissions: [domainPermission(OUTSIDE, "writer")] }), directory, opts),
    );
    expect(f.severity).toBe("high");
  });
});

describe("individual grants", () => {
  it("ignores a colleague", () => {
    expect(
      classifyFile(file({ permissions: [userPermission(`jo@${TENANT}`)] }), directory, opts),
    ).toEqual([]);
  });

  it("flags an outside person as external-user", () => {
    const f = only(
      classifyFile(file({ permissions: [userPermission(`contractor@${OUTSIDE}`)] }), directory, opts),
    );
    expect(f.category).toBe("external-user");
    expect(f.severity).toBe("medium");
  });

  it("flags a personal account higher than an ordinary outside address", () => {
    const f = only(
      classifyFile(file({ permissions: [userPermission("someone@gmail.com")] }), directory, opts),
    );
    expect(f.category).toBe("personal-account");
    expect(f.severity).toBe("high");
  });

  it("matches email domains case-insensitively", () => {
    expect(
      classifyFile(file({ permissions: [userPermission(`JO@${TENANT.toUpperCase()}`)] }), directory, opts),
    ).toEqual([]);
  });

  it("classifies a group the same way as a user", () => {
    const f = only(
      classifyFile(
        file({ permissions: [permission("group", "writer", { emailAddress: `team@${OUTSIDE}` })] }),
        directory,
        opts,
      ),
    );
    expect(f.category).toBe("external-user");
    expect(f.severity).toBe("high");
  });

  it("ignores a grant with no email address rather than guessing", () => {
    expect(classifyFile(file({ permissions: [permission("user", "reader")] }), directory, opts)).toEqual([]);
  });
});

describe("departed staff", () => {
  it("flags access still held by a suspended colleague", () => {
    const f = only(
      classifyFile(file({ permissions: [userPermission(`dana.left@${TENANT}`)] }), directory, opts),
    );
    expect(f.category).toBe("departed-access");
    expect(f.severity).toBe("high");
  });

  it("flags access held by a deleted colleague", () => {
    const f = only(
      classifyFile(file({ permissions: [userPermission(`sam.gone@${TENANT}`, "writer")] }), directory, opts),
    );
    expect(f.category).toBe("departed-access");
    expect(f.severity).toBe("critical");
  });

  it("flags a permission whose Google account is gone, with no directory help", () => {
    const f = only(
      classifyFile(
        file({ permissions: [userPermission("unknown@elsewhere.example.net", "reader", { deleted: true })] }),
        directory,
        opts,
      ),
    );
    expect(f.category).toBe("departed-access");
  });

  it("flags a file owned by someone who has left", () => {
    const findings = classifyFile(
      file({ ownerEmails: [`dana.left@${TENANT}`], permissions: [] }),
      directory,
      opts,
    );
    const f = only(findings);
    expect(f.category).toBe("owned-by-departed");
    expect(f.severity).toBe("medium");
  });

  it("does not double-report an active owner", () => {
    const f = file({
      ownerEmails: [`alex.carter@${TENANT}`],
      permissions: [userPermission(`alex.carter@${TENANT}`, "owner")],
    });
    expect(classifyFile(f, directory, opts)).toEqual([]);
  });
});

describe("expiry", () => {
  it("ignores a grant that has already expired", () => {
    const expired = userPermission(`contractor@${OUTSIDE}`, "reader", {
      expirationTime: "2026-01-01T00:00:00.000Z",
    });
    expect(classifyFile(file({ permissions: [expired] }), directory, opts)).toEqual([]);
  });

  it("still flags a grant that expires in the future", () => {
    const pending = userPermission(`contractor@${OUTSIDE}`, "reader", {
      expirationTime: "2027-01-01T00:00:00.000Z",
    });
    expect(classifyFile(file({ permissions: [pending] }), directory, opts)).toHaveLength(1);
  });
});

describe("shared drives", () => {
  it("skips inherited permissions on a file by default", () => {
    const f = sharedDriveFile({ permissions: [inherited(userPermission(`contractor@${OUTSIDE}`))] });
    expect(classifyFile(f, directory, opts)).toEqual([]);
  });

  it("still reports a permission applied directly to the file", () => {
    const f = sharedDriveFile({ permissions: [userPermission(`contractor@${OUTSIDE}`)] });
    expect(classifyFile(f, directory, opts)).toHaveLength(1);
  });

  it("reports inherited permissions when asked", () => {
    const f = sharedDriveFile({ permissions: [inherited(userPermission(`contractor@${OUTSIDE}`))] });
    expect(classifyFile(f, directory, { ...opts, skipInherited: false })).toHaveLength(1);
  });

  it("reports an outside member of the drive itself", () => {
    const d = sharedDrive({ permissions: [userPermission(`agency@${OUTSIDE}`, "fileOrganizer")] });
    const f = only(classifySharedDrive(d, directory, opts));
    expect(f.fileId).toBe("drive-abc");
    expect(f.category).toBe("external-user");
    expect(f.severity).toBe("high");
  });

  it("reports a departed member of the drive itself", () => {
    const d = sharedDrive({ permissions: [userPermission(`dana.left@${TENANT}`, "organizer")] });
    expect(only(classifySharedDrive(d, directory, opts)).category).toBe("departed-access");
  });
});

describe("ordering and coverage", () => {
  it("sorts findings by severity, worst first", () => {
    const f = file({
      permissions: [
        userPermission(`contractor@${OUTSIDE}`),
        anyonePermission("reader", true),
        userPermission("someone@gmail.com"),
      ],
    });
    expect(classifyFile(f, directory, opts).map((x) => x.severity)).toEqual([
      "critical",
      "high",
      "medium",
    ]);
  });

  it("marks a file whose permissions could not be read as degraded", () => {
    expect(isCoverageDegraded(file({ permissionsComplete: false }))).toBe(true);
    expect(isCoverageDegraded(file())).toBe(false);
  });

  it("returns no findings for a file nobody outside can reach", () => {
    const f = file({
      permissions: [
        userPermission(`alex.carter@${TENANT}`, "owner"),
        userPermission(`jo@${TENANT_ALIAS}`, "writer"),
        domainPermission(TENANT),
      ],
    });
    expect(classifyFile(f, directory, opts)).toEqual([]);
  });
});

describe("a personal account is not an organisation", () => {
  // Found by running a real scan from a gmail.com account: the tenant domain
  // was set to gmail.com, so every other Gmail user counted as a colleague
  // and sharing with a friend would never have been reported.
  const personal: DirectorySnapshot = {
    tenantDomains: new Set(),
    suspended: new Set(),
    deleted: new Set(),
    insiders: new Set(["me@gmail.com"]),
  };

  it("does not report the signed-in account's own access", () => {
    expect(
      classifyFile(file({ permissions: [userPermission("me@gmail.com")] }), personal, opts),
    ).toEqual([]);
  });

  it("reports another Gmail user as outside", () => {
    const findings = classifyFile(
      file({ permissions: [userPermission("someone.else@gmail.com")] }),
      personal,
      opts,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.category).toBe("personal-account");
  });
});
