// Vercel function entry: the compiled Nest app (nest build -> dist/serverless.js) handles every request.
module.exports = require('../dist/serverless').default;
