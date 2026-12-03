const https = require('https');

let cachedAgent = null;
let cachedKey = '';

const getProxyEnvKey = (proxyEnv = process.env) => {
  if (!proxyEnv || typeof proxyEnv !== 'object') {
    return '';
  }
  return [
    proxyEnv.HTTPS_PROXY || proxyEnv.https_proxy || '',
    proxyEnv.HTTP_PROXY || proxyEnv.http_proxy || '',
    proxyEnv.NO_PROXY || proxyEnv.no_proxy || '',
  ].join('|');
};

const hasOutboundProxyConfig = (proxyEnv = process.env) => {
  if (!proxyEnv || typeof proxyEnv !== 'object') {
    return false;
  }
  return Boolean(
    proxyEnv.HTTPS_PROXY ||
      proxyEnv.https_proxy ||
      proxyEnv.HTTP_PROXY ||
      proxyEnv.http_proxy
  );
};

/**
 * Create a proxy-aware HTTPS Agent from HTTP(S)_PROXY environment variables.
 */
const createOutboundHttpsAgent = (proxyEnv = process.env) => {
  if (!hasOutboundProxyConfig(proxyEnv)) {
    return null;
  }

  return new https.Agent({
    proxyEnv,
    keepAlive: false,
  });
};

/**
 * Return a cached outbound HTTPS proxy agent matching current proxy env vars, or null.
 */
const getOutboundHttpsAgent = () => {
  if (!hasOutboundProxyConfig(process.env)) {
    cachedAgent = null;
    cachedKey = '';
    return null;
  }

  const key = getProxyEnvKey(process.env);
  if (!cachedAgent || cachedKey !== key) {
    cachedAgent = createOutboundHttpsAgent(process.env);
    cachedKey = key;
  }

  return cachedAgent;
};

module.exports = {
  hasOutboundProxyConfig,
  createOutboundHttpsAgent,
  getOutboundHttpsAgent,
};
