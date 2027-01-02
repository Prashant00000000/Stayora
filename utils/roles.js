// @ts-check
// Admin roles and permissions (least privilege). Checked on the server for every admin request.
//
// A user is an admin when role === "admin". Which admin pages and actions they get depends on adminRole:
//   super       everything, including giving and taking admin roles and the security log
//   finance     payments, refunds (and approving large refunds), host payouts, reconciliation, booking exports
//   support     support tickets and call requests, warnings to users, reports on reviews and listings
//   operations  listing approvals, hiding listings, demo flags, reports, announcements, coupons, booking exports
//
// An admin saved before roles existed has no adminRole and is treated as "super", so no existing admin is locked out.
// Guests and hosts are normal users (role "user"); being a host is owning a listing, checked per listing.
const ROLES = ["super", "finance", "support", "operations"];
const LABELS = { super: "Super admin", finance: "Finance admin", support: "Support admin", operations: "Operations admin" };

const PERMISSIONS = {
    "admin.view":          ["super", "finance", "support", "operations"],   // the admin dashboard
    "ops.view":            ["super", "finance", "operations"],              // Admin > Operations (errors, jobs, reconciliation)
    "payments.view":       ["super", "finance"],
    "refunds.issue":       ["super", "finance"],
    "refunds.approve":     ["super", "finance"],
    "reconcile.run":       ["super", "finance"],
    "payouts.manage":      ["super", "finance"],                            // what hosts are owed, their bank details, payouts
    "bookings.export":     ["super", "finance", "operations"],
    "listings.review":     ["super", "operations"],
    "listings.moderate":   ["super", "operations"],                         // hide / unhide / demo flag
    "reports.handle":      ["super", "operations", "support"],
    "users.warn":          ["super", "support", "operations"],
    "users.suspend":       ["super", "operations"],
    "coupons.manage":      ["super", "operations"],
    "announcements.manage":["super", "operations", "support"],
    "support.handle":      ["super", "support"],
    "messages.handle":     ["super", "support"],                            // contact form messages
    "security.view":       ["super"],
    "roles.manage":        ["super"]
};

const roleOf = (user) => {
    if (!user || user.role !== "admin") return null;
    return ROLES.includes(user.adminRole) ? user.adminRole : "super";
};

function can(user, permission) {
    const r = roleOf(user);
    if (!r) return false;
    const allowed = PERMISSIONS[permission];
    if (!allowed) return false;   // unknown permission: deny (a typo must never open a door)
    return allowed.includes(r);
}

const permissionsOf = (user) => Object.keys(PERMISSIONS).filter(p => can(user, p));

module.exports = { ROLES, LABELS, PERMISSIONS, roleOf, can, permissionsOf };
