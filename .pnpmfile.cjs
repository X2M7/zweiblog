module.exports = {
  hooks: {
    readPackage(pkg) {
      // PicGo 3.0.2 does not import globby or ejs in its published CJS/ESM/CLI code.
      // Remove their unused dependency chains: globby -> micromatch -> braces
      // and ejs -> jake -> filelist/minimatch. The former includes
      // GHSA-vfj7-8cjw-p6xm, which has no upstream fix. Keep this version-specific;
      // rerun scripts/picgo-runtime.test.cjs before changing the pinned version.
      // pnpm 8 does not support the newer dependency-removal "-" override.
      if (pkg.name === 'picgo' && pkg.version === '3.0.2' && pkg.dependencies) {
        delete pkg.dependencies.globby;
        delete pkg.dependencies.ejs;
      }
      // Umi registers every node-libs-browser shim, but the admin bundle uses
      // no Node crypto API. Remove the unused fallback and its elliptic chain.
      // The matching index.js patch leaves unsupported imports as build errors.
      if (pkg.name === 'node-libs-browser' && pkg.version === '2.2.1' && pkg.dependencies) {
        delete pkg.dependencies['crypto-browserify'];
      }
      return pkg;
    },
  },
};
