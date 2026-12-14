// @ts-check
// SVG icons for the views: <%- icon("heart") %> gives
//   <svg class="ic" aria-hidden="true" focusable="false"><use href="/icons/sprite.svg?v=<hash>#i-heart"></use></svg>
// One cached file (public/icons/sprite.svg), one drawing style. Icons are decoration: the button or link around
// them carries the accessible name (aria-label or visible text). Names are fixed strings in the views, never user input.
const { assetHelper } = require("./assets.js");

/** @param {string} publicDir */
function iconHelper(publicDir) {
    const sprite = assetHelper(publicDir)("/icons/sprite.svg");
    /** @param {string} name @param {string} [cls] */
    return (name, cls) => {
        const n = String(name).replace(/[^a-z0-9-]/g, "");
        const c = String(cls || "").replace(/[^a-zA-Z0-9 _-]/g, "");
        return `<svg class="ic${c ? " " + c : ""}" aria-hidden="true" focusable="false"><use href="${sprite}#i-${n}"></use></svg>`;
    };
}

// Categories with a drawn icon (public/icons/sprite.svg #i-cat-<key>). A category added later without one keeps its
// Font Awesome icon from utils/constants.js, so nothing shows up blank.
const CATEGORY_ICONS = new Set(["beach", "mountain", "city", "countryside", "villa", "lake", "camping", "farm", "luxury", "budget"]);

/** @param {(name: string, cls?: string) => string} icon */
function categoryIconHelper(icon) {
    /** @param {{ key: string, icon?: string }} c */
    return (c) => CATEGORY_ICONS.has(c.key) ? icon("cat-" + c.key) : `<i class="fa-solid ${String(c.icon || "fa-house").replace(/[^a-z0-9 -]/g, "")}" aria-hidden="true"></i>`;
}

module.exports = { iconHelper, categoryIconHelper, CATEGORY_ICONS };
