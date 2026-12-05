import { makeHandler } from '../server/http.mjs';
import { productionStore } from '../server/store.mjs';

const vercelHost = process.env.VERCEL_URL ?? '';
const previewOrigin = process.env.VERCEL_ENV === 'preview' && /^[a-z0-9][a-z0-9-]*\.vercel\.app$/.test(vercelHost)
  ? 'https://' + vercelHost
  : undefined;

export default makeHandler({
  store: productionStore,
  origin: process.env.DPM_ORIGIN || previewOrigin
});
