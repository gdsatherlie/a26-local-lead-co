// GET /api/o?r=<report id>  -> 1x1 transparent GIF; logs an email open for the outreach tracker.
const { logEvent } = require('../lib/store');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

module.exports = async (req, res) => {
  const id = String((req.query && req.query.r) || '').toLowerCase();
  if (/^[a-z0-9]{20}$/.test(id)) await logEvent(id, 'open', req);
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  return res.status(200).send(GIF);
};
