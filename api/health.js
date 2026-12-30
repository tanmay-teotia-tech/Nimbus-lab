const handler = require('./[...path]');

module.exports = (req, res) => {
  req.url = '/health';
  return handler(req, res);
};
