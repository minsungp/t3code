module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", { unstable_transformImportMeta: true }]],
    // Arca fork: user-visible rebrand at bundle time. See ARCA-FORK-MOBILE.md.
    plugins: [require("./arca-brand.cjs").babelPlugin],
  };
};
