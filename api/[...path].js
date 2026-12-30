const { createApp } = require('../src/server');

let appPromise;
module.exports = async (req, res) => {
  if (!appPromise) {
    appPromise = createApp().then(({ app }) => app).catch(error => {
      appPromise = undefined;
      throw error;
    });
  }
  try {
    const app = await appPromise;
    return app(req, res);
  } catch (error) {
    console.error('Application initialization failed:', error.message);
    res.status(503).json({ error: 'Application is awaiting database setup' });
  }
};
