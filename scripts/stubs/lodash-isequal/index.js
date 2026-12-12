// Stand-in for the deprecated lodash.isequal (see package.json). electron-updater
// only compares plain update-info objects with it, so Node's deep equality fits.
"use strict";
module.exports = require("node:util").isDeepStrictEqual;
