'use strict';
// Vercel serverless entry: reuse the same http handler from server.js.
// server.js only listens when run directly (require.main === module),
// so importing it here is safe and keeps one implementation for all hosts.
const { server } = require('../server');

module.exports = (req, res) => {
  server.emit('request', req, res);
};
