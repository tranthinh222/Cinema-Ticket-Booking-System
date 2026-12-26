import 'dotenv/config';
import { getAuthConfig, getHttpConfig, getNotificationConfig } from './config/env.js';

// Validate the environment before serving any request (spec 3.5).
getAuthConfig();
getNotificationConfig();
getHttpConfig();

const { default: app } = await import('./app.js');
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});
