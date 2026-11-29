const notInK6 = () => {
  throw new Error(
    "k6/http is only available in the k6 (Goja) runtime — do not call from Jest tests.",
  );
};
module.exports = {
  post: notInK6,
  get: notInK6,
  request: notInK6,
};
module.exports.default = module.exports;
