/**
 * Builds nekocap-server into e2e/.stack/server-dist using the server's own
 * production webpack config, minus the step that copies the developer's
 * private `.env` and Firebase service account into the output. Nothing in the
 * server checkout is written to.
 */
const path = require("node:path");

const serverRoot = process.env.E2E_SERVER_DIR;
const outDir = process.env.E2E_SERVER_OUT_DIR;
if (!serverRoot || !outDir) {
  throw new Error("E2E_SERVER_DIR and E2E_SERVER_OUT_DIR must be set");
}

const config = require(path.join(serverRoot, "webpack.prod.js"));

module.exports = {
  ...config,
  output: { ...config.output, path: outDir },
  plugins: config.plugins.filter(
    (plugin) => plugin.constructor.name !== "CopyPlugin",
  ),
  // Faster builds; production minification is irrelevant for tests.
  optimization: { ...config.optimization, minimize: false },
};
